/** Reading requests about games. */
import { isSquare, PROMOTIONS } from '@chess-ish/engine';
import type { Move, PromotionType } from '@chess-ish/engine';
import { db, Refusal } from './backend.ts';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function uuid(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new Refusal('invalid_request', 400);
  return value;
}

/** Copies only known fields, so nothing else from the request is ever stored. */
export function parseMove(value: unknown): Move {
  const { from, to, promotion } = (value ?? {}) as Record<string, unknown>;
  const known = promotion === undefined || PROMOTIONS.includes(promotion as PromotionType);
  if (!isSquare(from) || !isSquare(to) || !known) throw new Refusal('invalid_request', 400);
  return promotion === undefined ? { from, to } : { from, to, promotion: promotion as PromotionType };
}

export async function userOf(request: Request): Promise<string> {
  const token = request.headers.get('authorization')?.replace(/^Bearer /i, '') ?? '';
  const { data } = token ? await db.auth.getClaims(token).catch(() => ({ data: null })) : { data: null };
  if (data?.claims.role !== 'authenticated') throw new Refusal('not_signed_in', 401);
  return data.claims.sub;
}
