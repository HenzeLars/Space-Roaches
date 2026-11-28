# Space-Roaches

Free browser-based space trading and combat simulator. Manual flight, rotating stations with skill-based docking, trading, and open sandbox gameplay. Hobby project – original design, no affiliation with any existing games.

## Tech

Three.js + TypeScript + Vite. Runs entirely in the browser, no installation needed to play.

## Development

```bash
npm install      # install dependencies once
npm run dev      # start the dev server (open the printed localhost URL)
npm run build    # type-check + production build into dist/
npm run preview  # preview the production build locally
```

## Controls (early build)

- **W / S** – thrust forward / reverse
- **← / →** or **A / D** – roll left / right
- **↓ / ↑** – pull back = nose up, push = nose down (plane-style)
- **Shift** – afterburner (spools up, drains energy, recharges when released)
- **Space** – fire lasers
- **C** – toggle cockpit / chase view
- **M** – galaxy map (click a system, **Enter** to jump, **M** to close)
- **Enter** – activate menu item (when docked); **↑/↓** or mouse to select
- **Hold left mouse + drag** – look around the ship (release to re-center)

## License

MIT – see [LICENSE](LICENSE).

## Disclaimer

> Space Roaches is an independent hobby project. It is not affiliated with, endorsed by, or connected to Frontier Developments, David Braben, Ian Bell or any other rights holders of the Elite franchise. All assets, code, names and designs are original. This is a free, non-commercial educational and fun project.