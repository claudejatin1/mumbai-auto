# Mumbai Metropolitan Region road network for Three.js

Real OpenStreetMap roads (planet file of 2026-12-21), turned into a connected, tiled, drivable network.
29,175 km of road, 322,501 segments, 253,932 junction and end points, 491 tiles of 4 x 4 km.

## Run it

Browsers block file loading from a double-clicked page, so serve the folder:

    python3 -m http.server 8000        # then open http://localhost:8000

## Use it in your game

```js
import * as THREE from 'three';
import { MumbaiRoads, FLAG } from './js/mumbai-roads.js';

const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true });   // stencil cuts underpasses out of the ground
const roads = await MumbaiRoads.load('data/', { radius: 1800 });
scene.add(roads.group);
const ground = new THREE.Mesh(plane, new THREE.MeshLambertMaterial({ color: 0xa8935f, ...roads.groundMaterialProps }));
ground.renderOrder = -20;                                                       // ground sits at y = 0

const start = roads.toGame(72.8347, 18.9220);      // longitude, latitude -> {x, z}
// every frame:
roads.update(player.x, player.z);                  // streams tiles and builds meshes
roads.setUnderground(camera.position.y < 0.5);
const r = roads.nearest(player.x, player.z, player.y);   // r.edge.name, r.y (road height), r.onRoad, r.lateral, r.dirX, r.dirZ
```

| Call | What it gives |
|---|---|
| `nearest(x, z, y, {range, filter})` | closest road, its height and heading. Pass `y` to tell a flyover from the road below |
| `pointAt(edge, s, offset)` | position `s` metres along a road, shifted sideways (+ is left) |
| `laneOffset(edge, dir, lane)` | sideways offset of a lane. `dir` 1 or -1, lane 0 is the kerb lane, traffic keeps left |
| `edgesAt(node)` | roads meeting at a junction (loaded area) |
| `pointsNear(x, z, r)` | traffic signals, toll booths, speed bumps, crossings |
| `await route({edge, s}, {edge, s})` | fastest route over the whole region, obeying one-ways and turn bans |

## Data

Units are metres: x = east, y = up, z = south. Origin (0, 0) is 19.05 N, 72.95 E.

- `data/manifest.json`: projection, tile list, road classes, flag values, region boundary, statistics
- `data/tiles/X_Z.json`: `names`, `edges` and `points` of one tile. An edge crossing a tile border is in both tiles with the same id
- `data/graph.bin`: whole-region graph, little-endian, in this order: node x,y,z in cm (int32), edge from,to (int32), length m (float32), flags (uint16), speed km/h (uint8), class (uint8), turn rules as from edge, via node, to edge, 1 = only / 0 = banned (int32)
- `data/overview.json`, `water.json`, `places.json`: main roads for a map screen, sea and lakes, place names

Edge record: `id, fromNode, toNode, class, flags, lanesForward, lanesBackward, width_dm, speed_kmh, layer, nameIndex, refIndex, osmWayId, xz_cm_delta, y_cm_delta?`. Coordinates are deltas in cm from the tile's corner; heights are deltas in cm and are left out for roads at ground level.

Flags (add together): oneway 1, bridge 2, tunnel 4, link 8, roundabout 16, private 32, toll 64, unpaved 128, lanesTagged 256, speedTagged 512, lit 1024, main 2048, widthTagged 4096. `main` marks roads you can both reach and leave, so spawn traffic there.

## What is real and what is estimated

- Real, from OpenStreetMap: road positions, junctions, names, classes, one-ways, bridges, tunnels, layers, signals, simple turn restrictions.
- Lanes are mapped on 16,308 of 322,501 segments and speed limits on 3,836. The rest use defaults per road class, set in `DEF` in `pipeline/2_build.py`. The flags `lanesTagged` and `speedTagged` tell you which is which.
- Heights are generated. OpenStreetMap has no elevations, so flyovers and underpasses get ramps of about 6% and clearance over what they cross. Natural hills are flat. 3,904 of 3,908 crossings have at least 5 m clearance.
- The region is the 15 districts and sub-districts Mumbai City, Mumbai Suburban, Thane, Kalyan, Bhiwandi, Ulhasnagar, Ambarnath, Vasai, Palghar, Uran, Panvel, Karjat, Khalapur, Pen and Alibag. Whole sub-districts add up to about 6,600 km2, slightly more than the official 6,328 km2.

## Rebuild

    pip install osmium shapely pyproj numpy scipy
    python pipeline/1_parse.py mumbai.osm.pbf work.pkl
    python pipeline/2_build.py work.pkl data
    python pipeline/3_check.py data work.pkl

## In progress

- `data/water/X_Z.json`: detailed water (sea, creeks, rivers, lakes, streams), wetland and sand polygons on the same 4 km tiles. The demo still draws the simplified `water.json`.
- Buildings: `pipeline/4_heights.py` and `6_buildings.py` are being tested; no building data is included yet.

## Licence

Road data © OpenStreetMap contributors, Open Database License 1.0. Your game must show "© OpenStreetMap contributors" with a link to
https://www.openstreetmap.org/copyright, and if you publish a changed version of this database you must share it under the same licence.
Three.js is MIT licensed (`vendor/LICENSE`).
