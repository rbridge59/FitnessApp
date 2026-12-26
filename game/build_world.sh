#!/bin/bash
# Makes everything in game/gen. Needs Python with numpy, scipy, scikit-image and Pillow, plus Blender for the trees.
# ARA is the assets folder of the CC0 body data: npm pack ara3d-data@1.4.0, then unpack it.
set -euo pipefail
cd "$(dirname "$0")/tools"
: "${ARA:?Set ARA to the unpacked ara3d-data assets folder}"
cp ../../shared/routes/british-coast.json ../gen/route.json
python3 terrain.py & python3 textures.py & python3 rider.py & python3 buildings.py &
blender -b -P trees_blender.py -- /tmp/trees.npz > /dev/null
wait
python3 scans.py # needs dl.polyhaven.org; without it the painted textures stay
python3 trees.py /tmp/trees.npz
python3 place.py
node london.mjs "${WEB:-../..}" # WEB: a checkout with the web app's Thames route, if this one lacks it
