import { describe, expect, it } from 'vitest';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { styleFor } from '../ui/mapStyle';

describe('map styles', () => {
  for (const look of ['cartoon', 'satellite'] as const) it(`${look} style is valid`, () => { expect(validateStyleMin(styleFor(look) as never)).toEqual([]); });
});
