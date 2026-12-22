# Undershade

A zenithal highlight previewer for miniatures. See where highlights and shadows
fall before you prime.

- Light from any angle, with real shadows, as a smooth gradient or in 2 to 8 bands
- Set the base, centre and front of the model by clicking and dragging
- Save the view as a PNG, or five labelled views on one sheet as a PNG or PDF

Try it with your own STL files. The [samples](samples/README.md) folder is for
models that are free to share.

## Privacy

Your STL files never leave your computer. Everything runs inside the page, which
contains no analytics or remote resources and tells the browser to block all
network requests. It works fully offline.

## Run it

1. Download `undershade.html` from the
   [latest release](https://github.com/EnderofDragon/Undershade/releases/latest).
2. Double-click it. It opens in your browser, with nothing to install.
3. Drop an STL file onto the page.

It is made for current desktop versions of Chrome, Edge, Firefox and Safari.
If something goes wrong, please [open an issue](https://github.com/EnderofDragon/Undershade/issues)
with your browser, its version and the Undershade version shown on the start screen.

## Build it

Requires [Node.js](https://nodejs.org).

    npm install
    npm run build                                    # creates dist/index.html
    npm run release                                  # creates release/undershade.html
    npm test                                         # parsing and geometry tests
    npx playwright install chromium firefox webkit   # once, before browser tests
    npm run test:browser                             # tests the built file
    npm run measure                                  # times a 1-million-triangle model

## Licence

[MIT](LICENSE). Models in the samples folder keep their own licences. The
previewer is built with [three.js](https://threejs.org), also under the MIT licence.

Built with [Claude Code](https://claude.com/claude-code).
