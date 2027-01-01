# Domus

Lighting for the house: a specification for replacing the spots and ceiling lights with COB linear LED, with ceiling fans and a proposal for the veranda and pool area, and a web app that controls every light and fan through Shelly devices on the home Wi-Fi.

- **Building work and whole budget:** [`docs/building-work.pdf`](docs/building-work.pdf), with everything that is counted, what is left for the electrician and the plumber, what you can do yourselves, how the stone wall, the car gate and the parking roof are built, and what is not counted.
- **Specification:** [`docs/lighting-spec.pdf`](docs/lighting-spec.pdf)
- **Tiling:** [`docs/tiling-spec.pdf`](docs/tiling-spec.pdf)
- **Air conditioning:** [`docs/air-conditioning.pdf`](docs/air-conditioning.pdf), with what is done and what is missing on the five Daikin units, a plan of the ducts and outlets to add, the heights, the order of work and the cost still to pay.
- **Solar hot water:** [`docs/hot-water.pdf`](docs/hot-water.pdf), with a 300 L tank in the laundry, two roof collectors, the pipe route to every bathroom, the kitchen and the laundry, and cost. It works by itself, outside the app.
- **Pool plant room:** [`docs/pool-plant-room.pdf`](docs/pool-plant-room.pdf), with photos of the equipment, an installation plan and picture, the safety contacts, pool robot and cost. The app's Pool page runs it.
- **Entrance driveway and rock:** [`docs/entrance-path.pdf`](docs/entrance-path.pdf), with earth-coloured render on the bare rock, one brushed concrete surface from the gate to the small stairs, a few long planters and solar lamps, how it is built, and the cost.
- **Optional solar extension:** [`docs/solar-extension.pdf`](docs/solar-extension.pdf), with panels, a battery, a car charging point, pool heating and control of the air conditioning. The app gets an Energy page that can run the heat pumps on spare solar power. The lighting does not depend on it.
- **App:** plan view, dimming, scenes, and schedules by time, sunrise or sunset. It talks to the Shelly devices directly, with no cloud account.

## Try it without any hardware

Needs Node.js 22 or newer. There is nothing to install.

```bash
npm run demo
```

Open http://localhost:8080. The lights and the pool plant are simulated. To see the Energy page of the solar extension as well, use this instead:

```bash
npm run demo:solar
```

## Run it in the house

Use a small computer that stays on, such as a Raspberry Pi. Set its time from the internet, because schedules depend on it.

1. Install the Shelly devices as in the specification. Set the RGBW and RGBWW controllers to the `light` profile.
2. Reserve a fixed address for each device in the router, and set the same password on every device.
3. Start the app:

   ```bash
   DOMUS_PASSWORD='choose-one' SHELLY_PASSWORD='device-password' npm start
   ```

4. On a phone on the same Wi-Fi, open `http://<computer address>:8080` and sign in.
5. On the **Devices** page, enter the address of each Shelly.

| Variable | Purpose |
| --- | --- |
| `DOMUS_PASSWORD` | Password for the app. Without it, the app only opens on the computer it runs on |
| `SHELLY_PASSWORD` | Password set on the Shelly devices |
| `DOMUS_SOLAR` | Set to `1` to show the Energy page, or set `enabled` to `true` in `config/solar.json` |
| `PORT` | Default `8080` |
| `DOMUS_DATA` | File for addresses, scenes and schedules. Default `data/domus.json` |

The app uses plain HTTP, so keep it on the home network. Do not forward its port on the router. Use a VPN for access from outside.

Wall buttons work without the app and without the internet, but the ones for LED lines need the home Wi-Fi. Schedules need the app to be running, and one missed while it is off is not run later.

## Change the house

`config/house.json` holds the rooms, circuits, devices and plan geometry. The app and the specification both use it. `config/prices.json` holds the prices and labour estimates for the cost page. `config/tiling.json` holds the tile names, areas and prices, and the adhesive, grout and waterproofing for each area, and `config/tiles.json` the position of every tile for the renders. Set `DOMUS_TILES` to a folder with the tile pictures to render the real tiles; without it, plain colours are used. `tools/illuminance.js` calculates the light level in each room. `config/solar.json` holds the size, heat pumps, control rules, assumptions and prices of the solar extension. `config/pool.json` holds the devices, hours, safety times and prices of the pool plant room. Set `enabled` to `false` there to hide the Pool page. `config/hot-water.json` holds the size, places and prices of the solar hot water system, and `tools/hotwater.js` calculates how much of it the sun heats. `config/hvac.json` holds the installed air conditioners and their places. `config/photos.json` holds the titles and captions of the photos on the web page. `tools/technical.py` builds the pictures of the plant room, the tank, the roof collectors and the space above the bedroom ceiling. `tools/solar.js` calculates the solar extension's yearly output and `tools/heat.js` the electricity the heat pumps need. The renders come from `tools/render-rooms.py`, which needs Blender's Python module and Pillow (`pip install bpy pillow`). `tools/textures.py` draws the tiles and wall murals for them. `tools/boundary.py` builds the car gate, the stone walls, the parking roof and the land around them. `tools/pergola.py` builds the timber pergola at bedroom 1. Set `DOMUS_CAR` to a Blender file with the objects `car` and `car 2` to show cars in the parking. After a change:

```bash
npm test
```

```bash
npm run spec
npm run page
```

`npm run spec` rebuilds all specifications and the budget. The PDF also needs Playwright. Without it, only the HTML file is updated.

`npm run page` then puts the renders, the specifications and a working demo of the app into one web page, `dist/domus.html`, which needs no other files. The demo runs the real app and server files in the browser with simulated devices. Every push to `main` publishes this page at https://svr-net.github.io/domus/ through `.github/workflows/pages.yml`.
