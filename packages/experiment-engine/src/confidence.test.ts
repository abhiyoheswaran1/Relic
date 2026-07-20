import { describe, it, expect } from 'vitest';
import { assessConfidence, safeToGenerate } from './confidence.js';

describe('assessConfidence', () => {
  it('never rates a single observation high', () => {
    const a = assessConfidence({
      successfulReproductions: 1,
      distinctInputs: 1,
      contradictions: 0,
      humanConfirmed: false,
    });
    expect(a.level).not.toBe('high');
  });

  it('rises to high with plentiful, diverse, clean reproduction', () => {
    const a = assessConfidence({
      successfulReproductions: 6,
      distinctInputs: 4,
      contradictions: 0,
      humanConfirmed: false,
    });
    expect(a.level).toBe('high');
    expect(a.score).toBeGreaterThan(0.7);
  });

  it('caps at medium when there is any unresolved contradiction', () => {
    const a = assessConfidence({
      successfulReproductions: 10,
      distinctInputs: 8,
      contradictions: 1,
      humanConfirmed: false,
    });
    expect(a.level).not.toBe('high');
  });

  it('treats human confirmation without contradiction as high', () => {
    const a = assessConfidence({
      successfulReproductions: 2,
      distinctInputs: 1,
      contradictions: 0,
      humanConfirmed: true,
    });
    expect(a.level).toBe('high');
  });

  it('keeps the basis alongside the score', () => {
    const basis = {
      successfulReproductions: 3,
      distinctInputs: 2,
      contradictions: 0,
      humanConfirmed: false,
    };
    expect(assessConfidence(basis).basis).toEqual(basis);
  });
});

describe('safeToGenerate', () => {
  it('is false when contradictions exist', () => {
    const a = assessConfidence({
      successfulReproductions: 5,
      distinctInputs: 4,
      contradictions: 2,
      humanConfirmed: true,
    });
    expect(safeToGenerate(a)).toBe(false);
  });

  it('is true for a clean human-confirmed claim', () => {
    const a = assessConfidence({
      successfulReproductions: 3,
      distinctInputs: 2,
      contradictions: 0,
      humanConfirmed: true,
    });
    expect(safeToGenerate(a)).toBe(true);
  });

  it('is true for a clean high-confidence claim without human confirmation', () => {
    const a = assessConfidence({
      successfulReproductions: 6,
      distinctInputs: 4,
      contradictions: 0,
      humanConfirmed: false,
    });
    expect(safeToGenerate(a)).toBe(true);
  });
});
