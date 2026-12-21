import { describe, expect, it } from 'vitest';
import { buildCountryList, REGIONS, regionFor } from '@ivf/shared';

describe('country regions', () => {
  it('puts every country in exactly one region', () => {
    const countries = buildCountryList();
    expect(countries.filter((c) => !regionFor(c.iso2)).map((c) => c.iso2)).toEqual([]);
    expect(new Set(countries.map((c) => regionFor(c.iso2))).size).toBe(REGIONS.length);
  });
});
