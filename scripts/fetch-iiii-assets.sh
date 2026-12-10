#!/usr/bin/env bash
# Copies the images of the live WordPress page /desafio-reset-metabolico-iiii/
# into public/assets/img/iiii/ so the static clone no longer depends on WordPress.
# Run once from the repo root: bash scripts/fetch-iiii-assets.sh
set -euo pipefail
BASE="https://desafiofernandanadaline.com/wp-content/uploads/2025/11"
DEST="public/assets/img/iiii"
mkdir -p "$DEST"
FILES=(
  LOGO1.png fundo11.webp foto-principal-Fernanda-769x1024-11.webp foto-como-funciona11.webp
  FOTO-2-VERUSKA11.webp Foto-Fernanda11.webp
  71.webp 4-751x1024-11.webp 1-673x1024-11.webp 31.webp 131.webp 12-853x1024-11.webp
  101.webp 91.webp 111.webp 81.webp 14-486x1024-21.webp 21.webp 51.webp
)
for f in "${FILES[@]}"; do
  curl -fsS -o "$DEST/$f" "$BASE/$f" && echo "ok  $f"
done
