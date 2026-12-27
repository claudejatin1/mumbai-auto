# Mumbai Metropolitan Region for Three.js: roads, buildings and water

Real OpenStreetMap roads (planet file of 2026-12-21), turned into a connected, tiled, drivable network, with 1.78 million buildings and detailed water.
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

Buildings and water are a second module beside the roads:

```js
import { MumbaiCity } from './js/mumbai-city.js';
const city = new MumbaiCity(roads, { radius: 1300 });   // about 900 suits phones
scene.add(city.group);
// every frame:
city.update(player.x, player.z, performance.now() / 1000);
const hit = city.collide(player.x, player.z, 0.85, player.y);   // null, or {x, z, building} pushed clear of the wall
```

Ground cover, trees, footpaths, lamps, stalls, railways and pylons are a third module:

```js
import { MumbaiScenery } from './js/mumbai-scenery.js';
const scenery = new MumbaiScenery(roads, city, { near: 420, far: 1000 });   // 240 and 600 suit phones
scene.add(scenery.group);
scenery.update(player.x, player.z);        // spends about 4 ms per call at most while building
scenery.landAt(x, z);                      // 'tree', 'built', 'park', 'mangrove', ...
scenery.hasPath(edge);                     // true if the road has a footpath, 1.8 m wide on each side, outside edge.width
```

Traffic is one more module on top of the roads:

```js
import { MumbaiTraffic } from './js/mumbai-traffic.js';
const traffic = new MumbaiTraffic(roads, { count: 600, max: 900, radius: 550 });   // about 320, 480 and 420 suit phones
scene.add(traffic.group);
// every frame, player = { x, y, z, h: heading, v: speed in m/s }:
traffic.update(dt, player, camera);
const bump = traffic.collide(player.x, player.z, 0.7, player.y);   // null, or {x, z, car} pushed clear of the vehicle
traffic.setCount(150);                             // lighter traffic; traffic.reset() after a teleport
```

Vehicles are motorbikes, scooters, autos, black and yellow taxis, hatchbacks, sedans, SUVs, tempos, trucks and red single and double-decker buses. Autos stay out of the island city, as in real life. They keep left, follow and overtake, squeeze into gaps, stop at mapped traffic signals and give way at other junctions. How busy each road is, the vehicle mix and the signal timing are invented, not measured, and turn restrictions are ignored. The settings are `TYPES`, `BUSY` and `CYCLE` at the top of the file.

People are a module on top of the roads, buildings and scenery:

```js
import { MumbaiPeople } from './js/mumbai-people.js';
const people = new MumbaiPeople(roads, city, scenery, { count: 260, radius: 230 });   // 120 and 150 suit phones
scene.add(people.group);
people.update(dt, player, camera);                 // every frame, with the same player as the traffic
people.setCount(100);                              // fewer people; people.reset() after a teleport
```

They walk along the footpaths and round the corner of the block, wait under bus shelters and on ground-level station platforms, buy and sell at stalls, stroll and chat in parks and on beaches, and play cricket on open grounds. They run out of the player's way and cannot be hit. Nobody crosses the street, and vehicles do not react to people. Where people are and how many is invented.

Ride missions are three small modules: `mumbai-rides.js` holds the rules, passengers and kerb markers, `mumbai-guide.js` gives turn-by-turn directions, and `mumbai-phone.js` is the phone on the screen:

```js
const guide = new RouteGuide(roads); scene.add(guide.group);
const rides = await MumbaiRides.load(roads, { city, areas: places, go: (route, spot) => guide.set(route, route?.goal) });
const car = createVehicle('auto'); car.seat.add(rides.seat); rides.setVehicle(car);      // from js/mumbai-vehicles.js, see below
scene.add(rides.group, car.group);
const phone = new RidePhone(rides, guide, { vehicles: PLAYER_VEHICLES, use: id => { /* swap the vehicle */ }, sound });   // sound: see Sound below
// every frame, hit = the player bumped into something:
rides.update(dt, player, hit);
if (guide.update(dt, player)) rides.reroute();     // true when the player left the route
phone.tick();                                      // a few times a second
rides.on((event, rides) => { /* offer, accept, board, ride, bump, paid, goal, cancel, phase */ });
```

A request comes in, the player accepts it, stops at the yellow ring, waits for the passenger to get in, drives to the orange ring and is paid. Fares follow Mumbai's metered auto fare since 1 September 2026 (₹27 for the first 1.5 km, then ₹18.22 per km, `FARE`). Tips, stars, timed jobs (`JOBS`, `FOOD_JOBS`) and the missions (`GOALS`) are invented. Money, ratings and missions are kept in the browser's localStorage. Passengers' names and lines are invented; the places are real.

`mumbai-mobile.js` makes the page work on phones: `MobilePlay` runs the touch buttons, the small screen layout and the full screen button, and `SmoothFrames` lowers sharpness, traffic and viewing distance when a phone stays below about 28 frames a second. On touch screens every button in `#acts` other than Autopilot and View goes behind the three dots, so new buttons can simply be added there. iPhones have no full screen for web pages, so there the button explains how to add the game to the home screen (`app.webmanifest`, `icons/`).

`sw.js` makes the installed game start without a connection. It saves the code and the base data at once, and map tiles as the player reaches them, because the whole map is 80 MB. Streets that were never visited stay empty offline. It fetches new files whenever there is a connection, so it needs no change when the game is updated.

| Call | What it gives |
|---|---|
| `nearest(x, z, y, {range, filter})` | closest road, its height and heading. Pass `y` to tell a flyover from the road below |
| `pointAt(edge, s, offset)` | position `s` metres along a road, shifted sideways (+ is left) |
| `laneOffset(edge, dir, lane)` | sideways offset of a lane. `dir` 1 or -1, lane 0 is the kerb lane, traffic keeps left |
| `edgesAt(node)` | roads meeting at a junction (loaded area) |
| `pointsNear(x, z, r)` | traffic signals, toll booths, speed bumps, crossings |
| `await reach({edge, s, dir}, metres)` | every road that can be reached within a driving distance |
| `await route({edge, s}, {edge, s})` | fastest route over the whole region, obeying one-ways and turn bans |

### Vehicles, food delivery and bike taxi

The player can drive an auto rickshaw, a scooty or a motorbike (`PLAYER_VEHICLES` in `js/mumbai-vehicles.js`). Pick one on the phone, with the vehicle button or with V; not in the middle of a job.

```js
import { PLAYER_VEHICLES, createVehicle } from './js/mumbai-vehicles.js';
const car = createVehicle('scooty');               // 'auto', 'scooty' or 'bike'
car.spec.top; car.spec.pull; car.spec.lean;        // how it handles
car.update(dt, steer, speed);                      // wheels and handlebar
car.carry(true);                                   // show the food box
```

On the two-wheelers the requests are bike taxi rides and food orders; either can be switched off on the phone (`rides.setDuty('food', false)`). Food is collected at a real restaurant, cafe or bakery from the map and taken to a nearby street or place. Bike taxi fares follow the Maharashtra fare set in September 2025 (₹15 for the first 1.5 km, then ₹10.27 per km, `BIKE_FARE`). Delivery pay (`DELIVERY`), dishes, customers and speeds are invented.

### YouTube on the phone

The YouTube button on the in-game phone opens `js/mumbai-youtube.js`: live channels, new songs (`CHANNELS` at the top of the file) and a box for any YouTube link. The video plays on the phone under the directions while you drive, in YouTube's own embedded player, so ads, age limits and blocked videos work as on YouTube. There is no search inside the game, because that needs a YouTube API key. YouTube requires the player to be at least 200 by 200 pixels with nothing on top of it, so the video pauses while the full map is open.

### Sound

`js/mumbai-sound.js` makes the engine of the player's vehicle, the engines and horns of the traffic around it, road noise, bumps and the horn. Hold H or the Horn button to use the horn. Everything is computed when the game starts, so there are no recordings to download or license. How engines and horns sound is set in `ENGINES`, `HORNS` and `SOUNDS` at the top of the file, and is a likeness, not a measurement of real vehicles. Only the nearest 10 vehicles (6 on phones) are heard one by one, the rest as a hum.

```js
import { GameSound } from './js/mumbai-sound.js';
const sound = new GameSound(document.getElementById('acts'));   // adds the horn and sound buttons; needs #spd on the page
sound.update(dt, { x, y, z, h, v, gas, hit, boost }, car, traffic.cars, camera);   // every frame
sound.rest();                                      // instead of update() while the game stands still, such as on the full map
sound.quiet = true;                                // turns the game down, as while a YouTube video plays
```

Browsers start sound only after the first tap or key. The Sound button and the switch under Earnings on the phone are the same setting. An iPhone with its ring switch on silent plays no game sound.

### Time of day

`js/mumbai-daylight.js` runs the clock under the small map: one game minute is 2 seconds (`MINUTE`), so a day takes 48 minutes. The sky, sun, moon, haze and water follow it. Street lamps, headlights, shop signs and windows come on one by one around sunset; lamps and headlights go off after sunrise. The Time button or T moves on to morning, day, evening and night, and then to Live, which follows the real time in Mumbai. The choice and the hour are kept in localStorage. The clock stands still on the full map.

```js
import { DayCycle, NIGHT } from './js/mumbai-daylight.js';
const day = new DayCycle({ scene, hemi, sun, city, roads, acts: document.getElementById('acts'), spot: true });   // spot: false suits phones
day.update(dt, camera, rig, pictureHeight);        // every frame; rig is the object that carries the player's vehicle
day.set(18.5);                                     // time lapse to 6:30 PM; day.hour = 18.5 jumps there at once
```

The colours are in `LOOK`, the hours for lamps, headlights, windows and shops in the tables below it. Lamp light on the ground is drawn as flat glowing shapes, not as real light sources, so it does not shine on people or vehicles; that keeps it fast. To make something else shine at night, use `NIGHT` in its shader. Which windows are lit and when is invented.

### Nitro boost

Shift, E or the Nitro button gives the auto rickshaw a boost to about 120 km/h (`js/mumbai-nitro.js`). One press burns until the tank is empty, after 4 seconds. Braking, hitting something or a second press stops it. The tank refills in 14 seconds and needs a quarter to start again. Starting a boost turns the autopilot off. To give another vehicle nitro, add `nitro: { top, pull }` to its entry in `PLAYER_VEHICLES`; flames also need `exhaustFlames` on its model.

### Full map

`mumbai-map.js` fills in the full map as the player zooms in: all streets, water, parks and railways first, then buildings, road names, stations and other places, and close up building names and food places. It reads the same tiles as the 3D world, only for the part in view, and paints them once into pictures so dragging stays smooth.

```js
import { MapDetail } from './js/mumbai-map.js';
const detail = new MapDetail(roads, city, { places, spots: rides.places, food: () => rides.foodPlaces(), redraw });
detail.draw(ctx, { x, z, k }, width, height, dpr, drawPlainMap);   // k = CSS pixels per metre
detail.labels(ctx, { x, z, k }, width, height, dpr);
detail.rest();                                     // when the map is closed
```

### First person view

The View button (or C) goes through Behind, Driver, High and Above. In the driver's view, drag to look around; the head turns back to the road while driving.

```js
import { Cockpit } from './js/mumbai-cockpit.js';
const cockpit = new Cockpit(); vehicle.add(cockpit.group); cockpit.group.visible = true;   // hide the outside model meanwhile
cockpit.update(dt, steer, speed);                                               // steer: 1 left to -1 right, speed in m/s
cockpit.place(camera, vehicle);                                                 // camera to the driver's eyes; use a near plane of about 0.2
```

`RiderView` in the same file is the view from a two-wheeler. The eye position (`eye`), the head, the cabin parts and the rider's arms are in that one file.

## Data

Units are metres: x = east, y = up, z = south. Origin (0, 0) is 19.05 N, 72.95 E.

- `data/manifest.json`: projection, tile list, road classes, flag values, region boundary, statistics
- `data/tiles/X_Z.json`: `names`, `edges` and `points` of one tile. An edge crossing a tile border is in both tiles with the same id
- `data/graph.bin`: whole-region graph, little-endian, in this order: node x,y,z in cm (int32), edge from,to (int32), length m (float32), flags (uint16), speed km/h (uint8), class (uint8), turn rules as from edge, via node, to edge, 1 = only / 0 = banned (int32)
- `data/buildings/X_Z.bin.gz`: buildings of one 2 x 2 km tile (outline, height, type, name). The byte layout is at the top of `pipeline/6_buildings.py`
- `data/water/X_Z.json`: three lists of polygons per 4 km tile: water, wetland (mostly mangrove), sand. Coordinates are x, z in 0.1 m from the tile corner; the first ring is the outline, the rest are holes
- `data/land/X_Z.bin.gz`: 400 x 400 bytes per 4 km tile, one land class per 10 m square (names in `manifest.scenery.land`)
- `data/objects/X_Z.json`: railway and metro tracks with heights, platforms, walls, bus stops, single trees, pylons and power lines. Layout at the top of `pipeline/8_scenery.py`
- `data/ride-places.json`: 3,040 stations, hospitals, malls, colleges, parks and other named places, each with the road and the spot where an auto stops. Layout at the top of `pipeline/10_ride_places.py`
- `data/food-places.json`: 2,494 restaurants, cafes, bakeries and other food places in the same layout
- `data/overview.json`, `water.json`, `places.json`: main roads for a map screen, sea and lakes, place names

Edge record: `id, fromNode, toNode, class, flags, lanesForward, lanesBackward, width_dm, speed_kmh, layer, nameIndex, refIndex, osmWayId, xz_cm_delta, y_cm_delta?`. Coordinates are deltas in cm from the tile's corner; heights are deltas in cm and are left out for roads at ground level.

Flags (add together): oneway 1, bridge 2, tunnel 4, link 8, roundabout 16, private 32, toll 64, unpaved 128, lanesTagged 256, speedTagged 512, lit 1024, main 2048, widthTagged 4096. `main` marks roads you can both reach and leave, so spawn traffic there.

## What is real and what is estimated

- Real, from OpenStreetMap: road positions, junctions, names, classes, one-ways, bridges, tunnels, layers, signals, simple turn restrictions.
- Lanes are mapped on 16,308 of 322,501 segments and speed limits on 3,836. The rest use defaults per road class, set in `DEF` in `pipeline/2_build.py`. The flags `lanesTagged` and `speedTagged` tell you which is which.
- Heights are generated. OpenStreetMap has no elevations, so flyovers and underpasses get ramps of about 6% and clearance over what they cross. Natural hills are flat. 3,904 of 3,908 crossings have at least 5 m clearance.
- The region is the 15 districts and sub-districts Mumbai City, Mumbai Suburban, Thane, Kalyan, Bhiwandi, Ulhasnagar, Ambarnath, Vasai, Palghar, Uran, Panvel, Karjat, Khalapur, Pen and Alibag. Whole sub-districts add up to about 6,600 km2, slightly more than the official 6,328 km2.

- **Buildings:** outlines are mapped by OpenStreetMap contributors where available and traced from satellite images by Google and Microsoft elsewhere. Outlines that overlapped a road were trimmed back.
- **Building heights:** about 24,800 come from the map (height or floor count). About 1.31 million are Google satellite estimates for 2023, good for the general skyline but often several metres off for one building, and tall towers can come out too low. The remaining 458,000 had no reading and use a typical height for their size. Wall colours, windows and shopfronts are invented.
- **Water:** sea, lakes, creeks and wide rivers are mapped shapes. Narrow streams and drains are mapped as lines, so their widths are typical values. The water surface is flat at y = 0.
- **Scenery:** tree cover, grass, fields and mangroves follow ESA's 10 m satellite map of 2021. Railways, metro viaducts, walls, bus stops and pylons are mapped. The exact spot of most trees, and all lamps, stalls, footpaths, shop signs, awnings, balconies, roof tanks and clutter are invented to fill the streets.

## Rebuild

    pip install osmium shapely pyproj numpy scipy pyarrow rasterio
    python pipeline/1_parse.py mumbai.osm.pbf work.pkl
    python pipeline/2_build.py work.pkl data
    python pipeline/3_check.py data work.pkl
    python pipeline/get_buildings.py buildings.parquet
    python pipeline/4_heights.py buildings.parquet heights.npy 39_EPSG_32643_2023_06_30.json 3b_EPSG_32643_2023_06_30.json
    python pipeline/5_water.py mumbai.osm.pbf data
    python pipeline/6_buildings.py buildings.parquet heights.npy data
    python pipeline/7_check_buildings.py data
    python pipeline/8_scenery.py mumbai.osm.pbf ESA_WorldCover_10m_2021_v200_N18E072_Map.tif data
    python pipeline/10_ride_places.py mumbai.osm.pbf data
    python pipeline/9_pack_web.py data webdata        # only for hosts that limit the number of files

`mumbai.osm.pbf` is any OpenStreetMap extract that covers the region (it is not in the repo). The two JSON files are the height index, from
https://storage.googleapis.com/open-buildings-temporal-data/v1/manifests/ . Step 2 clears `data/`, so run the steps in order.

## Licence

Map data © OpenStreetMap contributors, Open Database License 1.0. Building footprints: Overture Maps Foundation, including Google Open Buildings and Microsoft ML Buildings (ODbL). Building heights: Google Open Buildings 2.5D Temporal (ODbL), Sirko et al. 2023, arXiv:2310.11622. Your game must show "© OpenStreetMap contributors" with a link to
https://www.openstreetmap.org/copyright, and if you publish a changed version of this database you must share it under the same licence.
Land cover: © ESA WorldCover project / contains modified Copernicus Sentinel data (2021) processed by the ESA WorldCover consortium (CC BY 4.0).
Three.js is MIT licensed (`vendor/LICENSE`).
