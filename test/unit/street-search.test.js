import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { CITIES } from '../../js/data/cities.js';
import { roamSpot, startDirections } from '../../js/sim/roam.js';
import { startNear, townHere } from '../../js/ui/area-map.js';
import { findNames, streetNames, streetOfSpot } from '../../js/ui/map-names.js';
import { realTown } from '../helpers/real-town.js';

const spotAt = (x, z, options) => roamSpot(MAP, x, z, options);

for (const { id } of CITIES)
  test(`${id}: the start map finds every street, and a drive starts on it wherever that is possible`, () => {
    realTown(id);
    const { names, roads } = townHere();
    const streets = streetNames(roads);
    assert.ok(streets.length > 20);
    for (const street of streets) {
      const [name] = street.name;
      for (const query of [name, name.replace(/straße$/i, 'str')])
        assert.ok(
          findNames(query, [...names, ...streets])
            .slice(0, 40)
            .includes(street),
          `${query} finds ${name}`,
        );
      const { spot, isThere } = startNear(street, spotAt);
      assert.equal(
        isThere,
        street.edges.some((edge) => startDirections(MAP, edge).length > 0),
        `a start on ${name}`,
      );
      if (isThere) assert.equal(streetOfSpot(streets, MAP.edges[spot.edgeId].street, spot.x, spot.z), street, name);
      else assert.ok(spot, `a start near ${name}`);
    }
  });
