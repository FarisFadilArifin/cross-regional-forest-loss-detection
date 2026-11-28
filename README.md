# Deteksi Kehilangan Tutupan Pohon Lintas Wilayah

Machine Learning Solution Challenge, Cyan Academic Competition 2026. Studi ini mendukung **SDG 15** dengan memetakan kehilangan tutupan pohon dari pasangan komposit Sentinel-2. Model akhir menggunakan **wide early-fusion U-Net**. Checkpoint epoch 27 dan ambang 0,25 dipilih di validasi Kalimantan. Pengujian memakai enam lokasi yang terpisah.

**[Unduh laporan akhir MLSC (PDF)](output/pdf/laporan-mlsc.pdf)** · [Sumber LaTeX](report/laporan-mlsc.tex)

| Hasil uji | Lokasi | IoU | Precision | Recall |
| --- | ---: | ---: | ---: | ---: |
| Kalimantan | 2 | 0,569 | 0,682 | 0,774 |
| Sumatra | 4 | 0,575 | 0,704 | 0,758 |

Skor menunjukkan kesesuaian dengan referensi Hansen pada area yang dinilai. Recall kehilangan kecil pada 2019–2022 adalah 37,6%, dibandingkan 87,7% untuk kelompok referensi berisi 100 piksel atau lebih. [Tabel uji](forest_data/evaluation/d4a96ef804f8933e/wide_unet/test/metrics_by_region.csv) · [Recall berdasarkan ukuran](forest_data/evaluation/d4a96ef804f8933e/wide_unet/recall_by_loss_component_size.csv)

## Tim

**save faris ip XR wifi only**

| Peran | Nama |
| --- | --- |
| Ketua tim | Faris Fadil Arifin |
| Anggota 2 | Naufal Rafif Sitorus |
| Anggota 3 | Mochamad Lutfie Alfiansyah |

## Laporan

- [Laporan akhir PDF](output/pdf/laporan-mlsc.pdf) memuat daftar lengkap anggota dan NIM, metodologi, hasil uji lintas wilayah, dan analisis kesalahan.
- [Sumber LaTeX](report/laporan-mlsc.tex) dan [gambar laporan](report/figures)

Untuk kompilasi ulang dengan Tectonic, jalankan dari akar repositori.

    tectonic --outdir output/pdf report/laporan-mlsc.tex

## Cara menjalankan

1. **Persiapan data.** Notebook [01](01_prepare_data.ipynb) menyiapkan pasangan citra serta label Hansen di Google Earth Engine. Skrip [prepare_expanded_data.py](prepare_expanded_data.py) membangun perluasan wilayah dan periode dari data awal. Untuk mengulang pelatihan yang dilaporkan, gunakan [dataset latih dan validasi v2](https://www.kaggle.com/datasets/farisfadilarifin/forest-loss-sentinel-2-expanded-v2).
2. **Pelatihan akhir.** Buka [Notebook 04 di Kaggle](https://www.kaggle.com/code/farisfadilarifin/forest-loss-wide-u-net-sentinel-2-v2/output?scriptVersionId=373203357) atau [sumber lokalnya](04_train_expanded_model.ipynb). Notebook melatih model, memilih checkpoint dan ambang di validasi, lalu menyimpan `best.pt`.
3. **Evaluasi akhir.** Buka [Notebook 03 di Kaggle](https://www.kaggle.com/code/farisfadilarifin/forest-loss-wide-u-net-evaluation) atau [sumber evaluasi wide U-Net](03_evaluate_wide_unet_kaggle.ipynb). Lampirkan [dataset uji v2](https://www.kaggle.com/datasets/farisfadilarifin/forest-loss-sentinel-2-held-out-v2) dan keluaran Notebook 04. Evaluasi memverifikasi checkpoint lalu menghitung metrik dan menulis GeoTIFF. Untuk pengulangan lokal, letakkan dataset uji di `forest_data/d4a96ef804f8933e/kaggle_tests` dan checkpoint di `forest_data/d4a96ef804f8933e/kaggle_checkpoints/wide_unet/best.pt`. Gunakan Jupyter, PyTorch, NumPy, SciPy, Rasterio, dan Matplotlib.

Notebook pelatihan dan evaluasi serta kedua dataset v2 bersifat publik di Kaggle. Repositori memuat kode, laporan, dan tabel metrik. Raster dan bobot model tersedia melalui tautan Kaggle di atas.

### Eksperimen dan materi belajar

- [Notebook 02](02_train_models.ipynb) dan [03 pilot](03_evaluate_models.ipynb) membandingkan lima arsitektur pada dataset awal.
- [Notebook 05](05_train_small_loss_experiment.ipynb) menguji pengambilan sampel kehilangan kecil pada dataset yang diperluas.
- Buka [study.html](study.html) secara lokal untuk melihat pasangan citra Dumai, mempelajari arsitektur, dan mencoba soal.

## Atribusi data

Dataset menggunakan data Copernicus Sentinel-2 yang dimodifikasi pada 2019, 2022, dan 2025 serta Cloud Score+ oleh Google Earth Engine. Referensi kehilangan bersumber dari Hansen/UMD/Google/USGS/NASA Global Forest Change v1.13. Label disaring berdasarkan tahun, kondisi daratan dan tajuk awal, serta cakupan observasi sebelum diselaraskan ke grid studi. [Sentinel-2](https://developers.google.com/earth-engine/datasets/catalog/COPERNICUS_S2_SR_HARMONIZED) · [Cloud Score+](https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_CLOUD_SCORE_PLUS_V1_S2_HARMONIZED) · [Hansen v1.13](https://developers.google.com/earth-engine/datasets/catalog/UMD_hansen_global_forest_change_2025_v1_13) · [Lisensi label CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
