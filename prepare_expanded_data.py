"""Build a versioned Sentinel-2 dataset with multiple periods and geographic holdouts."""

import argparse
import csv
import hashlib
import json
import os
import shutil
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import ee
import numpy as np
import rasterio
import requests
from rasterio.windows import Window


ROOT = Path(__file__).resolve().parent
OLD = ROOT / "forest_data/fe56cefb57120a8e"
SITE_SIZE = 1536
TILE_SIZE = 768
SITE_POINTS = [
    ("sanggau", "train", 110.58, -0.08),
    ("sekadau", "train", 110.94, -0.13),
    ("sintang", "train", 111.60, 0.12),
    ("nanga_pinoh", "train", 111.73, -0.59),
    ("tumbang_titi", "train", 110.57, -2.04),
    ("pangkalan_bun", "train", 111.69, -2.52),
    ("kuala_kurun", "train", 113.94, -0.95),
    ("muara_teweh", "train", 114.91, -0.95),
    ("putussibau", "validation", 112.97, 0.86),
    ("tamiang_layang", "validation", 115.19, -2.08),
    ("sampit", "local_test", 113.20, -2.66),
    ("sangatta", "local_test", 117.40, 0.55),
    ("dumai", "external_test", 101.29, 1.61),
    ("rengat", "external_test", 102.49, -0.47),
    ("muara_bulian", "external_test", 103.19, -1.68),
    ("sekayu", "external_test", 103.76, -2.82),
]
PERIODS = {
    "2019_2022": (2019, 2022, 2020, 2021),
    "2022_2025": (2022, 2025, 2023, 2024),
    "2019_2025": (2019, 2025, 2020, 2024),
}


def load_preparation():
    book = json.loads((ROOT / "01_prepare_data.ipynb").read_text(encoding="utf-8"))
    scope = {"__name__": "__main__"}
    for index in (1, 3, 5):
        exec(compile("".join(book["cells"][index]["source"]), "01_prepare_data.ipynb", "exec"), scope)
    return scope


PREP = load_preparation()
NODATA = PREP["NODATA"]
IGNORE = PREP["IGNORE"]
BANDS = PREP["BANDS"]


def design_dataset():
    original = json.loads((OLD / "kaggle_source/dataset.json").read_text(encoding="utf-8"))
    legacy = []
    for block in original["blocks"]:
        if block["split"] in PREP["SOURCE_SPLITS"]:
            legacy.append({**block, "period": "2019_2025"})

    sites = []
    for name, split, lon, lat in SITE_POINTS:
        x, y = PREP["PROJECT"].transform(lon, lat)
        pixel = PREP["RESOLUTION"]
        half_span = SITE_SIZE * pixel // 2
        sites.append(dict(block_id=name, site=name, region="Sumatra" if split == "external_test" else "Kalimantan",
                          split=split, crs=PREP["CRS"], width=SITE_SIZE, height=SITE_SIZE, pixel_size=pixel,
                          left=pixel * round(x / pixel) - half_span, top=pixel * round(y / pixel) + half_span))
    # One physical footprint per site. Repeated dates are assigned to the same split.
    PREP["check_splits"]([*original["blocks"], *sites])
    blocks = [row.copy() for row in legacy]
    for site in sites:
        for period in ("2019_2022", "2022_2025"):
            blocks.append({**site, "block_id": f"{site['site']}_{period}", "period": period})
    design = {key: value for key, value in original.items()
              if key not in {"dataset_id", "before", "after", "loss_years", "blocks"}}
    design.update(periods={key: dict(before=window(b), after=window(a), loss_years=[f, l])
                           for key, (b, a, f, l) in PERIODS.items()},
                  legacy_dataset_id=original["dataset_id"], blocks=blocks)
    dataset_id = hashlib.sha256(json.dumps(design, sort_keys=True).encode()).hexdigest()[:16]
    for block in blocks:
        block["file"] = f"{dataset_id}_{block['block_id']}.tif"
    design["dataset_id"] = dataset_id
    return design, legacy, sites


def window(year):
    return [f"{year}-06-01", f"{year}-11-01"]


def site_metadata(site):
    area = PREP["ee_region"](ee, site, padding=40)
    collection = ee.ImageCollection(PREP["SENTINEL2"]).filterBounds(area)
    scores = ee.ImageCollection(PREP["CLOUD_SCORE"]).filterBounds(area)
    metadata = []
    for year in (2019, 2022, 2025):
        imagery = collection.filterDate(*window(year)).map(
            lambda image: image.set("utc_day", image.date().format("yyyy-MM-dd")))
        matching = scores.filterDate(*window(year))
        metadata.append(ee.Dictionary({
            "scenes": imagery.reduceColumns(ee.Reducer.toList(2), ["utc_day", "system:index"]).get("list"),
            "scores": matching.aggregate_array("system:index"),
        }))
    return dict(zip((2019, 2022, 2025), ee.List(metadata).getInfo()))


def year_image(metadata):
    score_ids = set(metadata["scores"])
    days = defaultdict(list)
    for day, index in sorted(metadata["scenes"]):
        if index in score_ids:
            image = ee.Image(f"{PREP['SENTINEL2']}/{index}")
            score = ee.Image(f"{PREP['CLOUD_SCORE']}/{index}").select("cs_cdf")
            days[day].append(PREP["clear_reflectance"](image.addBands(score, overwrite=True), ee))
    if len(days) < PREP["MIN_OBSERVATIONS"]:
        raise ValueError(f"Only {len(days)} days have a matching Cloud Score+ asset.")
    daily = ee.ImageCollection.fromImages([ee.ImageCollection.fromImages(images).mosaic() for images in days.values()])
    enough_days = daily.select(BANDS[0]).count().gte(PREP["MIN_OBSERVATIONS"])
    return daily.median().updateMask(enough_days).unmask(NODATA, False).rename(BANDS).toFloat()


def reference_image():
    hansen = ee.Image(PREP["HANSEN"])
    eligible = hansen.select("datamask").eq(1).And(hansen.select("treecover2000").gte(PREP["CANOPY_MIN"]))
    return hansen.select("lossyear").unmask(0).where(eligible.Not(), IGNORE).unmask(IGNORE, False).rename("lossyear").toFloat()


def grid_window(row, x, y, width, height):
    return dict(row, left=row["left"] + x * row["pixel_size"], top=row["top"] - y * row["pixel_size"],
                width=width, height=height)


def write_raster(path, row, data, names):
    temporary = path.with_suffix(".tmp.tif")
    with rasterio.open(temporary, "w", driver="GTiff", width=row["width"], height=row["height"],
                       count=len(names), dtype="float32", crs=row["crs"],
                       transform=PREP["Affine"](*PREP["grid"](row["left"], row["top"])), nodata=NODATA,
                       tiled=True, blockxsize=128, blockysize=128, compress="deflate", predictor=3) as destination:
        destination.write(data)
        destination.descriptions = tuple(names)
    PREP["read_block"](temporary, row, bands=len(names), load=len(names) == 13)
    os.replace(temporary, path)


def fetch(image, row, path, names):
    if path.exists():
        PREP["read_block"](path, row, bands=len(names))
        return path
    params = dict(crs=PREP["EE_CRS"], crs_transform=PREP["grid"](row["left"], row["top"]),
                  dimensions=[row["width"], row["height"]], format="GEO_TIFF")
    for attempt in range(3):
        try:
            response = requests.get(image.getDownloadURL(params), timeout=(20, 150))
            if response.ok:
                temporary = path.with_suffix(".download")
                temporary.write_bytes(response.content)
                PREP["read_block"](temporary, row, bands=len(names))
                os.replace(temporary, path)
                return path
            problem = response.text[:300]
            if "memory" in problem.lower():
                break
            if response.status_code not in {408, 429, 500, 502, 503, 504}:
                raise ValueError(f"HTTP {response.status_code}: {problem}")
        except (requests.RequestException, ee.EEException) as error:
            problem = str(error)
            if "memory" in problem.lower():
                break
        time.sleep(2**attempt)
    if min(row["width"], row["height"]) <= 192:
        raise RuntimeError(f"{path.name}: {problem}")
    width, height = row["width"] // 2, row["height"] // 2
    data = np.empty((len(names), row["height"], row["width"]), dtype=np.float32)
    for y in (0, height):
        for x in (0, width):
            part = grid_window(row, x, y, width, height)
            child = path.with_name(f"{path.stem}_{y}_{x}.tif")
            fetch(image, part, child, names)
            with rasterio.open(child) as source:
                data[:, y:y + height, x:x + width] = source.read()
    write_raster(path, row, data, names)
    return path


def site_download(site, root, blocks, workers):
    members = [row for row in blocks if row["site"] == site["site"]]
    if all((root / "rasters" / row["file"]).exists() for row in members):
        for row in members:
            PREP["read_block"](root / "rasters" / row["file"], row)
        return site["site"]

    staging = root / "tiles" / site["site"]
    staging.mkdir(parents=True, exist_ok=True)
    refs = [("hansen", reference_image(), ["lossyear"])]
    for year, metadata in site_metadata(site).items():
        refs.append((str(year), year_image(metadata), BANDS))
    arrays = {name: np.empty((len(bands), SITE_SIZE, SITE_SIZE), dtype=np.float32) for name, _, bands in refs}
    with ThreadPoolExecutor(max_workers=workers) as pool:
        pending = {}
        for name, image, names in refs:
            for y in range(0, SITE_SIZE, TILE_SIZE):
                for x in range(0, SITE_SIZE, TILE_SIZE):
                    row = grid_window(site, x, y, TILE_SIZE, TILE_SIZE)
                    work = pool.submit(fetch, image, row, staging / f"{name}_{y}_{x}.tif", names)
                    pending[work] = name, y, x
        for task in as_completed(pending):
            name, y, x = pending[task]
            with rasterio.open(task.result()) as source:
                arrays[name][:, y:y + TILE_SIZE, x:x + TILE_SIZE] = source.read()

    year = arrays["hansen"][0]
    bands = [f"{time_name}_{band}" for time_name in ("before", "after") for band in BANDS] + ["label"]
    for row in members:
        before, after, first, last = PERIODS[row["period"]]
        first_image, last_image = arrays[str(before)], arrays[str(after)]
        seen = (first_image[0] != NODATA) & (last_image[0] != NODATA)
        prior = (year > 0) & (year < first - 2000)
        ambiguous = (year > last - 2000) & (year <= after - 2000)
        eligible = (year != IGNORE) & ~prior & ~ambiguous & seen
        labels = np.where(eligible, (year >= first - 2000) & (year <= last - 2000), IGNORE)
        stack = np.concatenate([np.where(seen, first_image, NODATA), np.where(seen, last_image, NODATA), labels[None]])
        write_raster(root / "rasters" / row["file"], row, stack.astype(np.float32), bands)
        print(f"{row['block_id']} · {seen.mean():.1%} paired coverage · {np.count_nonzero(labels == 1):,} loss pixels", flush=True)
    return site["site"]


def copy_raster(source, destination):
    if destination.is_file():
        return
    try:
        os.link(source, destination)
    except OSError:
        shutil.copy2(source, destination)


def package(design, root, targets=("kaggle_source", "kaggle_tests")):
    groups = {"kaggle_source": PREP["SOURCE_SPLITS"], "kaggle_tests": PREP["TEST_SPLITS"]}
    for name in targets:
        splits = groups[name]
        folder = root / name
        (folder / "rasters").mkdir(parents=True, exist_ok=True)
        counts = defaultdict(Counter)
        rows = []
        for block in design["blocks"]:
            split = block["split"]
            if split not in splits:
                continue
            source = root / "rasters" / block["file"]
            with rasterio.open(source) as image:
                labels = image.read(13)
            counts[split].update({int(value): int(number) for value, number in zip(*np.unique(labels, return_counts=True))})
            copy_raster(source, folder / "rasters" / block["file"])
            rows.append({"dataset_id": design["dataset_id"], **block})
        for split in splits:
            assert counts[split][0] and counts[split][1], f"{split} must contain both classes."
        with (folder / "manifest.csv").open("w", newline="", encoding="utf-8") as handle:
            writer = csv.DictWriter(handle, fieldnames=[*PREP["FIELDS"], "period"])
            writer.writeheader()
            writer.writerows(rows)
        PREP["save_json"](folder / "dataset.json", design)
        print(f"{name}: {len(rows)} rasters, {len({row['site'] for row in rows})} areas", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", required=True)
    parser.add_argument("--site-workers", type=int, default=4)
    parser.add_argument("--tile-workers", type=int, default=5)
    arguments = parser.parse_args()
    design, legacy, sites = design_dataset()
    root = ROOT / "forest_data" / design["dataset_id"]
    (root / "rasters").mkdir(parents=True, exist_ok=True)
    PREP["save_json"](root / "design.json", design)
    print(f"Dataset {design['dataset_id']} · {len(sites)} new areas · {len(design['blocks'])} paired rasters", flush=True)
    expanded = {row["block_id"]: row for row in design["blocks"]}
    for old in legacy:
        copy_raster(OLD / "kaggle_source/rasters" / old["file"], root / "rasters" / expanded[old["block_id"]]["file"])
    PREP["EE_PROJECT"] = arguments.project
    PREP["connect_earth_engine"]()
    failed = []
    with ThreadPoolExecutor(max_workers=arguments.site_workers) as pool:
        futures = {pool.submit(site_download, site, root, design["blocks"], arguments.tile_workers): site for site in sites}
        for work in as_completed(futures):
            name = futures[work]["site"]
            try:
                print("Finished", work.result(), flush=True)
            except Exception as error:
                failed.append(name)
                print(f"{name} paused: {error}", flush=True)
    if failed:
        raise RuntimeError(f"Rerun to resume {', '.join(failed)}. Saved tiles will be reused.")
    package(design, root)


if __name__ == "__main__":
    main()
