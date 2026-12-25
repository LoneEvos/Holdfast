# Food pictures

The pictures in `public/shelf` are drawn by code: `scene.glsl` describes the packages and a graphics card traces the light. No photos, no stock pictures and no real brands. The app does not need this folder.

Run these inside `art/` (Windows with Microsoft Edge):

1. `node server.mjs` and leave it open
2. `node run.mjs '[["jar",1,640,800,160]]' a 100` for one package. The numbers are the scene, width, height and passes
3. `node export.mjs`

Scenes: 0 empty, 1 jar, 2 bread, 3 greens, 4 bar, 5 tub, 6 sack, 7 carton, 8 jug, 9 eggs, 10 a wide shelf with all of them.
