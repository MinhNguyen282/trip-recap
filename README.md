# trip-recap

Animated videos of the Tà Năng – Phan Dũng trek, built with [Remotion](https://www.remotion.dev) from a Garmin tracklog.

- `tracks/`: the trek in three GPX files (position, elevation, time)
- `video/ta-nang-phan-dung.mp4`: rendered vertical video
- `TrekStory` (9:16) and `TrekMap3D` (16:9): the two compositions

## Run

```sh
npm install
npm run dev                                   # preview in Remotion Studio
npx remotion render TrekStory out/trek.mp4 --gl=angle
```

To rebuild the data from the tracks: `uv run prepare_data.py`.

## Credits

- Satellite imagery: [Sentinel-2 cloudless by EOX](https://s2maps.eu) (modified Copernicus Sentinel data 2020), licensed [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/); this covers `public/trek.jpg` and the rendered video
- Elevation: [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/)
- Map rendering: [MapLibre GL JS](https://maplibre.org)
- Remotion has its own [license terms](https://www.remotion.dev/license)
