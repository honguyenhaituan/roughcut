import { describe, it, expect, afterEach } from 'vitest';
import { env } from './env';

describe('env.polishEnabled', () => {
  const original = process.env.POLISH_ENABLED;
  afterEach(() => {
    if (original === undefined) delete process.env.POLISH_ENABLED;
    else process.env.POLISH_ENABLED = original;
  });

  it('is false by default (unset)', () => {
    delete process.env.POLISH_ENABLED;
    expect(env.polishEnabled()).toBe(false);
  });
  it('is true only for the exact string "true"', () => {
    process.env.POLISH_ENABLED = 'true';
    expect(env.polishEnabled()).toBe(true);
  });
  it('is false for any other truthy-looking value', () => {
    process.env.POLISH_ENABLED = '1';
    expect(env.polishEnabled()).toBe(false);
    process.env.POLISH_ENABLED = 'yes';
    expect(env.polishEnabled()).toBe(false);
  });
});
