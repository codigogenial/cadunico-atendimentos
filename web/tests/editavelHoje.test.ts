import { describe, it, expect } from 'vitest';
import { editavelHoje } from '../src/lib/datas';

describe('editavelHoje', () => {
  const agora = new Date(2026, 11, 28, 10, 0, 0); // 28/12/2026 10h local
  it('data de hoje é editável', () => {
    expect(editavelHoje({ data: '2026-12-28', created_at: '2026-12-28T12:00:00Z' }, agora)).toBe(true);
  });
  it('data anterior registrada hoje é editável', () => {
    expect(editavelHoje({ data: '2026-12-20', created_at: new Date(2026, 11, 28, 8).toISOString() }, agora)).toBe(true);
  });
  it('data anterior registrada em outro dia não é editável', () => {
    expect(editavelHoje({ data: '2026-12-20', created_at: new Date(2026, 11, 20, 8).toISOString() }, agora)).toBe(false);
  });
  it('sem created_at e data anterior não é editável', () => {
    expect(editavelHoje({ data: '2026-12-20', created_at: null }, agora)).toBe(false);
  });
});
