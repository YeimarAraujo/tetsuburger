import { expect, it } from "vitest";
import { parseStreetRoute } from "./street-route";
const line = [
  [-73.25, 10.4],
  [-73.26, 10.45],
];
const expected = {
  distanceMeters: 400,
  durationSeconds: 60,
  path: [
    [10.4, -73.25],
    [10.45, -73.26],
  ],
};
it("adapta OSRM y Geoapify al mismo recorrido", () => {
  expect(
    parseStreetRoute(
      {
        routes: [
          { distance: 400, duration: 60, geometry: { coordinates: line } },
        ],
      },
      false,
    ),
  ).toEqual(expected);
  expect(
    parseStreetRoute(
      {
        features: [
          {
            properties: { distance: 400, time: 60 },
            geometry: { coordinates: [line] },
          },
        ],
      },
      true,
    ),
  ).toEqual(expected);
});
it("rechaza rutas vacías", () =>
  expect(() => parseStreetRoute({ routes: [] }, false)).toThrow());
