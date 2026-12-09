import type { Hono } from "hono";
import { type Bindings, bad, clean, intIn, rateLimited } from "./lib";

export type SubRow = {
  id: number; owner: string; name: string; category: string; price: number; cycle: string;
  start_date: string; end_date: string | null; next_date: string | null; paid_count: number | null; share_count: number; share_role: string;
  rating: number; cancel_url: string; memo: string; created_at: string; updated_at: string;
};

const CYCLES = new Set(["monthly", "yearly", "trial"]);
const ROLES = new Set(["leader", "member"]);
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** 회사용으로 열었으면 BAZE 구성원 id, 아니면 브라우저가 만든 익명 id. 둘 다 없으면 빈 문자열. */
const ownerOf = (h: (k: string) => string | undefined) => (h("x-baze-user") || clean(h("x-sub-user"), 64)).slice(0, 64);

function parse(b: Record<string, unknown>) {
  const name = clean(b.name, 60);
  const price = intIn(b.price, 0, 100_000_000, -1);
  const cycle = CYCLES.has(String(b.cycle)) ? String(b.cycle) : "monthly";
  const start = clean(b.start_date, 10);
  const end = clean(b.end_date, 10);
  const next = clean(b.next_date, 10);
  const cancelUrl = clean(b.cancel_url, 500);
  if (!name) return { error: "플랫폼 이름을 적어 주세요" };
  if (price < 0) return { error: "결제 요금을 숫자로 적어 주세요" };
  if (!isDate(start)) return { error: "시작일을 골라 주세요" };
  if (end && !isDate(end)) return { error: "만료일 형식이 맞지 않아요" };
  if (next && !isDate(next)) return { error: "다음 결제일 형식이 맞지 않아요" };
  if (cancelUrl && !/^https?:\/\//.test(cancelUrl)) return { error: "해지 링크는 http(s):// 로 시작해야 해요" };
  return {
    value: {
      name, price, cycle, start_date: start, end_date: end || null, next_date: next || null,
      paid_count: b.paid_count === null || b.paid_count === undefined || b.paid_count === "" ? null : intIn(b.paid_count, 0, 10000, 0),
      category: clean(b.category, 20) || "기타",
      share_count: intIn(b.share_count, 1, 50, 1),
      share_role: ROLES.has(String(b.share_role)) ? String(b.share_role) : "member",
      rating: intIn(b.rating, 1, 5, 3),
      cancel_url: cancelUrl,
      memo: clean(b.memo, 300),
    },
  };
}

export function mountSubscriptions(app: Hono<{ Bindings: Bindings }>) {
  app.get("/subscriptions", async c => {
    const owner = ownerOf(k => c.req.header(k));
    if (!owner) return c.json({ rows: [] });
    const { results } = await c.env.DB.prepare("SELECT * FROM subscription WHERE owner = ? ORDER BY id DESC LIMIT 500").bind(owner).all<SubRow>();
    return c.json({ rows: results });
  });

  app.post("/subscriptions", async c => {
    const owner = ownerOf(k => c.req.header(k));
    if (!owner) return bad(c, "브라우저 저장소가 막혀 있어 저장할 수 없어요");
    if (await rateLimited(c, "sub-create", 200, 600)) return bad(c, "잠시 뒤 다시 시도해 주세요", 429);
    const p = parse(await c.req.json().catch(() => ({})));
    if ("error" in p) return bad(c, p.error!);
    const v = p.value!;
    const r = await c.env.DB.prepare(
      `INSERT INTO subscription (owner, name, category, price, cycle, start_date, end_date, next_date, paid_count, share_count, share_role, rating, cancel_url, memo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    ).bind(owner, v.name, v.category, v.price, v.cycle, v.start_date, v.end_date, v.next_date, v.paid_count, v.share_count, v.share_role, v.rating, v.cancel_url, v.memo).first<SubRow>();
    return c.json({ row: r }, 201);
  });

  app.put("/subscriptions/:id", async c => {
    const owner = ownerOf(k => c.req.header(k));
    if (!owner) return bad(c, "없는 구독이에요", 404);
    if (await rateLimited(c, "sub-write", 300, 600)) return bad(c, "잠시 뒤 다시 시도해 주세요", 429);
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return bad(c, "없는 구독이에요", 404);
    const row = await c.env.DB.prepare("SELECT * FROM subscription WHERE id = ? AND owner = ?").bind(id, owner).first<SubRow>();
    if (!row) return bad(c, "없는 구독이에요", 404);
    const b = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    // 별점만 바꾸는 빠른 수정
    if (Object.keys(b).length === 1 && "rating" in b) {
      const r = await c.env.DB.prepare("UPDATE subscription SET rating = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND owner = ? RETURNING *")
        .bind(intIn(b.rating, 1, 5, row.rating), id, owner).first<SubRow>();
      return c.json({ row: r });
    }
    const p = parse({ ...row, ...b });
    if ("error" in p) return bad(c, p.error!);
    const v = p.value!;
    const r = await c.env.DB.prepare(
      `UPDATE subscription SET name=?, category=?, price=?, cycle=?, start_date=?, end_date=?, next_date=?, paid_count=?, share_count=?, share_role=?, rating=?, cancel_url=?, memo=?,
       updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND owner = ? RETURNING *`,
    ).bind(v.name, v.category, v.price, v.cycle, v.start_date, v.end_date, v.next_date, v.paid_count, v.share_count, v.share_role, v.rating, v.cancel_url, v.memo, id, owner).first<SubRow>();
    return c.json({ row: r });
  });

  app.delete("/subscriptions/:id", async c => {
    const owner = ownerOf(k => c.req.header(k));
    if (!owner) return bad(c, "없는 구독이에요", 404);
    if (await rateLimited(c, "sub-write", 300, 600)) return bad(c, "잠시 뒤 다시 시도해 주세요", 429);
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return bad(c, "없는 구독이에요", 404);
    const r = await c.env.DB.prepare("DELETE FROM subscription WHERE id = ? AND owner = ?").bind(id, owner).run();
    if (!r.meta.changes) return bad(c, "없는 구독이에요", 404);
    return c.json({ ok: true });
  });
}
