import { useEffect, useMemo, useRef, useState } from "react";
import { Download, ExternalLink, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { SubForm } from "../components/SubForm";
import { Stars } from "../components/Stars";
import { localCache } from "../lib/cache";
import {
  CATEGORIES, CYCLE_LABEL, type Sub, type SubInput, dDay, daysUntil, monthlyPrice, myShare, nextBilling, paidCycles, paidSoFar, sanitizeSubInput, subsApi, today, won,
} from "../lib/subs";

type Filter = "all" | "shared" | "trial";
type Sort = "due" | "price" | "rating" | "recent" | "category";
const SORTS: { key: Sort; label: string }[] = [
  { key: "due", label: "결제일 임박 순" }, { key: "price", label: "월 지출금 높은 순" }, { key: "rating", label: "별점 낮은 순" }, { key: "category", label: "카테고리별 (지출 높은 순)" }, { key: "recent", label: "최근 추가 순" },
];
const PALETTE = ["#1b5e46", "#2f7d9a", "#d28b12", "#c8451f", "#6b5ca5", "#8a9a5b", "#b06a8c", "#7c8595"];

export default function Home() {
  const [rows, setRows] = useState<Sub[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("due");
  const [editing, setEditing] = useState<Sub | null | "new">(null);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [deleting, setDeleting] = useState(false);
  const [persisted, setPersisted] = useState(false);
  const [cacheAt, setCacheAt] = useState<string | null>(null);
  const [base, setBase] = useState(() => today());
  const [toast, setToast] = useState("");
  const toastTimer = useRef<number | null>(null);

  const say = (m: string) => {
    setToast(m);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2500);
  };
  const fail = (e: unknown) => say(e instanceof Error ? e.message : "잠시 뒤 다시 시도해 주세요");

  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current); }, []);
  useEffect(() => {
    localCache.requestPersist().then(setPersisted);
    subsApi.list().then(setRows).catch(e => { setRows([]); fail(e); });
  }, []);
  useEffect(() => {
    const syncDay = () => setBase(p => { const n = today(); return n === p ? p : n; });
    const id = window.setInterval(syncDay, 60_000);
    window.addEventListener("visibilitychange", syncDay);
    window.addEventListener("focus", syncDay);
    return () => { window.clearInterval(id); window.removeEventListener("visibilitychange", syncDay); window.removeEventListener("focus", syncDay); };
  }, []);
  useEffect(() => {
    if (rows === null) return;
    localCache.save(rows).then(setCacheAt);
  }, [rows]);

  const enriched = useMemo(() => (rows ?? []).map(s => {
    const next = nextBilling(s, base);
    return { s, next, days: next ? daysUntil(next, base) : null, mine: myShare(s), list: monthlyPrice(s), paid: paidSoFar(s, base), cycles: paidCycles(s, base) };
  }), [rows, base]);

  const total = enriched.reduce((a, r) => a + r.list, 0);
  const mine = enriched.reduce((a, r) => a + r.mine, 0);
  const receivable = enriched.filter(r => r.s.share_role === "leader" && r.s.share_count > 1).reduce((a, r) => a + r.list - r.mine, 0);
  const paidTotal = enriched.reduce((a, r) => a + r.paid, 0);
  const cancel = enriched.filter(r => r.s.rating <= 2);
  const upcoming = enriched.filter(r => r.days !== null && r.days >= 0 && r.days <= 7).sort((a, b) => a.days! - b.days!);

  const shown = useMemo(() => {
    const catTotal = new Map<string, number>();
    for (const r of enriched) catTotal.set(r.s.category, (catTotal.get(r.s.category) ?? 0) + r.mine);
    const f = enriched.filter(r => filter === "all" || (filter === "shared" ? r.s.share_count > 1 : r.s.cycle === "trial"));
    const by: Record<Sort, (a: typeof f[0], b: typeof f[0]) => number> = {
      due: (a, b) => (a.days ?? 9e9) - (b.days ?? 9e9),
      price: (a, b) => b.mine - a.mine,
      rating: (a, b) => a.s.rating - b.s.rating || b.mine - a.mine,
      recent: (a, b) => b.s.id - a.s.id,
      category: (a, b) => {
        if (a.s.category !== b.s.category) {
          const ta = catTotal.get(a.s.category) ?? 0, tb = catTotal.get(b.s.category) ?? 0;
          return tb - ta || CATEGORIES.indexOf(a.s.category) - CATEGORIES.indexOf(b.s.category) || a.s.category.localeCompare(b.s.category, "ko");
        }
        return b.mine - a.mine || a.s.name.localeCompare(b.s.name, "ko");
      },
    };
    return [...f].sort(by[sort]);
  }, [enriched, filter, sort]);

  const byCategory = useMemo(() => {
    const m = new Map<string, { total: number; items: { id: number; name: string; mine: number }[] }>();
    for (const r of enriched) {
      const g = m.get(r.s.category) ?? { total: 0, items: [] };
      g.total += r.mine; g.items.push({ id: r.s.id, name: r.s.name, mine: r.mine });
      m.set(r.s.category, g);
    }
    return [...m.entries()].map(([c, g]) => [c, g.total, g.items.sort((a, b) => b.mine - a.mine)] as const).sort((a, b) => b[1] - a[1]);
  }, [enriched]);
  const pct = (v: number) => (mine > 0 ? `${Math.round((v / mine) * 100)}%` : "0%");

  const save = async (v: SubInput) => {
    if (editing === "new") { const row = await subsApi.create(v); setRows(p => [row, ...(p ?? [])]); say("구독을 추가했어요"); }
    else if (editing) { const row = await subsApi.update(editing.id, v); setRows(p => (p ?? []).map(r => (r.id === row.id ? row : r))); say("저장했어요"); }
    setEditing(null);
  };
  const remove = async () => {
    if (!editing || editing === "new") return;
    const id = (editing as Sub).id;
    try {
      await subsApi.remove(id);
      setRows(p => (p ?? []).filter(r => r.id !== id));
      setSelected(p => { if (!p.has(id)) return p; const n = new Set(p); n.delete(id); return n; });
      say("목록에서 지웠어요");
    } catch (e) { fail(e); }
    setEditing(null);
  };
  const allShownSelected = shown.length > 0 && shown.every(r => selected.has(r.s.id));
  const toggleOne = (id: number) => setSelected(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = () => setSelected(p => {
    const n = new Set(p);
    if (allShownSelected) for (const r of shown) n.delete(r.s.id);
    else for (const r of shown) n.add(r.s.id);
    return n;
  });
  const removeSelected = async () => {
    const ids = [...selected];
    if (!ids.length || deleting) return;
    if (!confirm(`선택한 구독 ${ids.length}개를 목록에서 지울까요?`)) return;
    setDeleting(true);
    const removed = new Set<number>();
    try {
      for (const id of ids) { await subsApi.remove(id); removed.add(id); }
      say(`구독 ${removed.size}개를 지웠어요`);
    } catch (e) { fail(e); }
    finally {
      if (removed.size > 0) {
        setRows(p => (p ?? []).filter(r => !removed.has(r.id)));
        setSelected(p => new Set([...p].filter(id => !removed.has(id))));
      }
      setDeleting(false);
    }
  };
  const rate = async (s: Sub, rating: number) => {
    if (rating === s.rating) return;
    setRows(p => (p ?? []).map(r => (r.id === s.id ? { ...r, rating } : r)));
    try { await subsApi.update(s.id, { rating }); } catch (e) { fail(e); setRows(p => (p ?? []).map(r => (r.id === s.id ? s : r))); }
  };
  const fileRef = useRef<HTMLInputElement>(null);
  const exportFile = () => {
    if (!rows?.length) return say("내려받을 구독이 없어요");
    const data = rows.map(({ id: _id, ...r }) => r);
    const blob = new Blob([JSON.stringify({ app: "smart-subscription", version: 1, exported_at: new Date().toISOString(), subscriptions: data }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `구독목록_${today()}.json`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say(`구독 ${rows.length}개를 파일로 저장했어요`);
  };
  const importFile = async (file: File) => {
    if (file.size > 2 * 1024 * 1024) return say("파일이 너무 커요. 2MB 이하의 파일만 불러올 수 있어요");
    try {
      const parsed = JSON.parse(await file.text()) as { subscriptions?: unknown[] };
      const list = Array.isArray(parsed?.subscriptions) ? parsed.subscriptions.slice(0, 500) : null;
      if (!list) return say("이 앱에서 내려받은 파일이 아니에요");
      const valid = list.map(sanitizeSubInput).filter((v): v is SubInput => v !== null);
      if (!valid.length) return say("불러올 수 있는 구독 항목이 없어요");
      const have = new Set((rows ?? []).map(r => `${r.name}|${r.start_date}|${r.price}`));
      const fresh = valid.filter(v => !have.has(`${v.name}|${v.start_date}|${v.price}`));
      if (!fresh.length) return say("이미 모두 들어 있는 구독이에요");
      const made: Sub[] = [];
      for (const v of fresh) {
        try { made.push(await subsApi.create(v)); } catch { /* skip invalid/failed row */ }
      }
      if (!made.length) return say("구독을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요");
      setRows(p => [...made.reverse(), ...(p ?? [])]);
      const skipped = valid.length - fresh.length;
      say(`구독 ${made.length}개를 불러왔어요${skipped ? ` (${skipped}개는 이미 있어서 건너뜀)` : ""}`);
    } catch { say("파일을 읽지 못했어요. 이 앱에서 내려받은 파일인지 확인해 주세요"); }
  };
  const cancelHref = (s: Sub) => (/^https?:\/\//.test(s.cancel_url) ? s.cancel_url : `https://www.google.com/search?q=${encodeURIComponent(`${s.name} 구독 해지`)}`);

  return (
    <div className="min-h-screen bg-[#f2f4f0] text-ink" style={{ wordBreak: "keep-all" }}>
      <header className="sticky top-0 z-10 border-b border-line bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-page items-center justify-between px-5 py-3 lg:px-8">
          <div className="flex items-baseline gap-3">
            <h1 className="text-step-1 font-semibold tracking-heading">스마트 구독 관리</h1>
            <span className="hidden text-step--1 text-ink-3 sm:inline">내 정기구독을 한 화면에서</span>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={exportFile} title="내 구독 목록을 파일로 내려받아요" className="flex h-control items-center gap-1.5 rounded-control border border-line bg-white px-3 text-step--1 hover:bg-ground-2">
              <Download size={16} /> <span className="hidden sm:inline">파일로 저장</span>
            </button>
            <button onClick={() => fileRef.current?.click()} title="저장한 파일을 올려 구독 목록을 불러와요" className="flex h-control items-center gap-1.5 rounded-control border border-line bg-white px-3 text-step--1 hover:bg-ground-2">
              <Upload size={16} /> <span className="hidden sm:inline">파일 불러오기</span>
            </button>
            <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" aria-label="구독 파일 선택"
              onChange={e => { const f = e.target.files?.[0]; if (f) importFile(f); e.target.value = ""; }} />
            <button onClick={() => setEditing("new")} className="flex h-control items-center gap-1.5 rounded-control bg-[#1b5e46] px-4 font-medium text-white hover:bg-[#174f3b]">
              <Plus size={18} /> 새 구독 추가
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-page px-5 py-6 lg:px-8 lg:py-8">
        <section aria-label="이번 달 요약" className="grid grid-cols-2 gap-x-5 gap-y-5 border-b border-ink/15 pb-6 tabular-nums lg:grid-cols-[1fr_auto_1fr_auto_1.2fr_auto_0.85fr] lg:items-start">
          <div>
            <p className="text-step--1 leading-snug text-ink-3">이번 달 총 정가 <span className="text-ink-3/70">(연간은 월 환산)</span></p>
            <p className="mt-1.5 text-step-4 font-semibold leading-none tracking-display lg:text-step-5">{won(total)}</p>
          </div>
          <span className="hidden pt-8 text-step-3 leading-none text-ink-3 lg:block" aria-hidden>−</span>
          <div>
            <p className="text-step--1 leading-snug text-ink-3">N빵으로 덜어낸 금액</p>
            <p className="mt-1.5 text-step-4 font-semibold leading-none tracking-display text-[#1b5e46] lg:text-step-5">{won(total - mine)}</p>
          </div>
          <span className="hidden pt-8 text-step-3 leading-none text-ink-3 lg:block" aria-hidden>=</span>
          <div>
            <p className="text-step--1 leading-snug text-ink-3">내 월 지출금</p>
            <p className="mt-1.5 text-step-4 font-semibold leading-none tracking-display lg:text-step-5">{won(mine)}</p>
            <p className="mt-3 text-step--1 leading-snug text-ink-2">
              지금까지 누적 <b className="text-ink">{won(paidTotal)}</b>
              {receivable > 0 && <> · 파티장으로 받을 돈 <b className="text-[#1b5e46]">{won(receivable)}</b></>}
            </p>
          </div>
          <span className="hidden w-px self-stretch bg-ink/15 lg:block" aria-hidden />
          <div>
            <p className="text-step--1 leading-snug text-ink-3">해지 추천 (별점 2점 이하)</p>
            <p className={`mt-1.5 text-step-4 font-semibold leading-none tracking-display lg:text-step-5 ${cancel.length ? "text-[#c8451f]" : ""}`}>{cancel.length}건</p>
          </div>
        </section>

        <section className="mt-6 grid grid-cols-1 gap-6 lg:mt-8 xl:grid-cols-[7fr_3fr]">
          <div className="min-w-0 rounded-card border border-line bg-white">
            <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3 text-step--1 lg:px-5">
              {([["all", "전체"], ["shared", "N빵만"], ["trial", "무료체험"]] as [Filter, string][]).map(([k, l]) => (
                <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k}
                  className={`rounded-full px-3 py-1 ${filter === k ? "bg-ink text-white" : "text-ink-2 hover:bg-ground-2"}`}>{l}</button>
              ))}
              {selected.size > 0 && (
                <div className="flex items-center gap-2 border-l border-line pl-3">
                  <span className="font-medium text-ink">{selected.size}개 선택됨</span>
                  <button type="button" onClick={removeSelected} disabled={deleting}
                    className="flex h-8 items-center gap-1 rounded-control bg-[#c8451f] px-3 font-medium text-white hover:bg-[#ab3a19] disabled:opacity-60">
                    <Trash2 size={14} /> {deleting ? "삭제 중…" : "선택 삭제"}
                  </button>
                  <button type="button" onClick={() => setSelected(new Set())} className="h-8 rounded-control px-2 text-ink-2 hover:bg-ground-2">해제</button>
                </div>
              )}
              <label className="ml-auto flex items-center gap-2 text-ink-2">
                정렬
                <select value={sort} onChange={e => setSort(e.target.value as Sort)} className="h-8 rounded-control border border-line bg-field px-2 text-ink">
                  {SORTS.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
              </label>
            </div>

            {rows === null ? (
              <p className="px-5 py-16 text-center text-ink-3">불러오는 중…</p>
            ) : rows.length === 0 ? (
              <div className="px-5 py-16 text-center">
                <p className="text-step-1 font-medium">아직 등록한 구독이 없어요</p>
                <p className="mt-2 text-ink-2">플랫폼, 요금, 시작일만 적으면 다음 결제일과 월 지출금을 계산해 드려요.</p>
                <div className="mt-6 flex justify-center gap-2">
                  <button onClick={() => setEditing("new")} className="h-control rounded-control bg-[#1b5e46] px-5 font-medium text-white hover:bg-[#174f3b]">첫 구독 추가</button>
                  <button onClick={() => fileRef.current?.click()} className="h-control rounded-control border border-line px-5 hover:bg-ground-2">파일 불러오기</button>
                </div>
              </div>
            ) : shown.length === 0 ? (
              <p className="px-5 py-16 text-center text-ink-3">이 조건에 맞는 구독이 없어요.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-step--1 tabular-nums">
                  <thead className="text-left text-ink-3">
                    <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-normal 2xl:[&>th]:px-4">
                      <th className="w-10 !pr-0">
                        <input type="checkbox" aria-label="현재 목록 전체 선택" className="h-4 w-4 cursor-pointer accent-[#1b5e46]"
                          checked={allShownSelected} onChange={toggleAll} />
                      </th>
                      <th>플랫폼</th><th>다음 결제</th><th>만료일</th><th className="text-right">정가</th><th>N빵</th><th className="text-right">월 지출금</th><th className="text-right">누적 지출</th><th>선호도</th><th><span className="sr-only">동작</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map(({ s, next, days, mine, paid, cycles }) => {
                      const low = s.rating <= 2;
                      const soon = days !== null && days <= 3;
                      const checked = selected.has(s.id);
                      return (
                        <tr key={s.id} className={`group border-t border-line [&>td]:px-3 [&>td]:py-3 2xl:[&>td]:px-4 ${checked ? "bg-[#f7f9f5]" : ""}`}>
                          <td className="w-10 !pr-0">
                            <input type="checkbox" aria-label={`${s.name} 선택`} className="h-4 w-4 cursor-pointer accent-[#1b5e46]"
                              checked={checked} onChange={() => toggleOne(s.id)} />
                          </td>
                          <td className="whitespace-nowrap">
                            <div className="flex items-center gap-2 text-step-0 font-medium leading-snug">
                              {s.name}
                              {s.cycle === "trial" && <span className="rounded-full bg-warn/15 px-2 py-0.5 text-[11px] font-medium text-warn">체험</span>}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-ink-3">
                              <span>{s.category}</span>
                              <span aria-hidden>·</span>
                              <span>{CYCLE_LABEL[s.cycle]}</span>
                              {s.memo && <span className="max-w-36 truncate">· {s.memo}</span>}
                            </div>
                          </td>
                          <td className="whitespace-nowrap">
                            {next ? (
                              <>
                                <div className={soon ? "font-semibold text-[#c8451f]" : "font-medium"}>{dDay(days!)}</div>
                                <div className="text-ink-3">{next.replace(/-/g, ".")}{s.cycle === "trial" ? " 만료" : ""}</div>
                              </>
                            ) : <span className="text-ink-3">종료됨</span>}
                          </td>
                          <td className="whitespace-nowrap">
                            {s.end_date ? (
                              <>
                                <div className={daysUntil(s.end_date, base) <= 7 ? "font-medium text-[#c8451f]" : "text-ink-2"}>{s.end_date.replace(/-/g, ".")}</div>
                                <div className="text-ink-3">{dDay(daysUntil(s.end_date, base))}</div>
                              </>
                            ) : <span className="text-ink-3">—</span>}
                          </td>
                          <td className="text-right text-ink-2">{won(s.price)}{s.cycle === "yearly" && <div className="text-ink-3">월 {won(s.price / 12)}</div>}</td>
                          <td>{s.share_count > 1 ? <>{s.share_count}명<div className="text-ink-3">{s.share_role === "leader" ? "파티장" : "파티원"}</div></> : <span className="text-ink-3">—</span>}</td>
                          <td className="text-right font-semibold text-step-0">{won(mine)}</td>
                          <td className="text-right whitespace-nowrap">
                            {s.cycle === "trial" && s.paid_count === null ? <span className="text-ink-3">체험 중</span> : (
                              <>
                                <div className="text-ink-2">{won(paid)}</div>
                                <div className="text-ink-3">{cycles}회 결제</div>
                              </>
                            )}
                          </td>
                          <td><Stars value={s.rating} onChange={r => rate(s, r)} /></td>
                          <td>
                            <div className="flex items-center justify-end gap-1.5">
                              <button onClick={() => setEditing(s)} aria-label={`${s.name} 수정`} className="grid h-8 w-8 place-items-center rounded-control text-ink-3 hover:bg-ground-2 hover:text-ink"><Pencil size={15} /></button>
                              <a href={cancelHref(s)} target="_blank" rel="noopener noreferrer"
                                className={`flex h-8 items-center gap-1 whitespace-nowrap rounded-control px-2.5 font-medium ${low ? "bg-[#c8451f] text-white hover:bg-[#ab3a19]" : "border border-line hover:bg-ground-2"}`}>
                                해지하기 <ExternalLink size={13} />
                              </a>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <aside className="grid gap-5 md:grid-cols-3 xl:block xl:space-y-5">
            <div className="rounded-card border border-line bg-white p-5">
              <h2 className="font-semibold">다가오는 결제 · 만료 <span className="font-normal text-ink-3">7일</span></h2>
              {upcoming.length === 0 ? <p className="mt-3 text-step--1 text-ink-3">7일 안에 돌아오는 결제가 없어요.</p> : (
                <ul className="mt-3 divide-y divide-line text-step--1">
                  {upcoming.slice(0, 6).map(({ s, days, mine }) => (
                    <li key={s.id} className="flex items-center gap-3 py-2">
                      <span className={`w-12 shrink-0 font-semibold tabular-nums ${days! <= 3 ? "text-[#c8451f]" : ""}`}>{dDay(days!)}</span>
                      <span className="min-w-0 flex-1 truncate">{s.name}{s.cycle === "trial" && <span className="text-warn"> 체험 만료</span>}</span>
                      <span className="tabular-nums text-ink-2">{s.share_count > 1 ? `N빵 1/${s.share_count}: ` : ""}{won(mine)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className={`rounded-card border p-5 ${cancel.length ? "border-[#c8451f]/40 bg-[#fff4ef]" : "border-line bg-white"}`}>
              <h2 className={`font-semibold ${cancel.length ? "text-[#c8451f]" : ""}`}>해지 추천 리스트</h2>
              {cancel.length === 0 ? <p className="mt-3 text-step--1 text-ink-3">별점을 2점 이하로 내리면 여기에 모여요.</p> : (
                <ul className="mt-3 space-y-2 text-step--1">
                  {cancel.map(({ s, mine }) => (
                    <li key={s.id} className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate">{s.name} <span className="text-ink-3">★ {s.rating}점</span></span>
                      <span className="tabular-nums text-ink-2">월 {won(mine)}</span>
                      <a href={cancelHref(s)} target="_blank" rel="noopener noreferrer" className="text-[#c8451f] underline-offset-2 hover:underline">해지 ↗</a>
                    </li>
                  ))}
                  <li className="pt-1 text-ink-2">전부 해지하면 매달 <b className="text-ink">{won(cancel.reduce((a, r) => a + r.mine, 0))}</b> 아껴요.</li>
                </ul>
              )}
            </div>

            {byCategory.length > 0 && mine > 0 && (
              <div className="rounded-card border border-line bg-white p-5">
                <h2 className="font-semibold">카테고리별 월 지출금</h2>
                <div className="mt-4 flex items-start gap-5">
                  <div className="relative h-28 w-28 shrink-0 rounded-full" aria-hidden style={{
                    background: `conic-gradient(${byCategory.map(([, v], i, arr) => {
                      const from = arr.slice(0, i).reduce((a, [, x]) => a + x, 0) / mine * 100;
                      return `${PALETTE[i % PALETTE.length]} ${from}% ${from + v / mine * 100}%`;
                    }).join(", ")})` }}>
                    <div className="absolute inset-4 rounded-full bg-white" />
                  </div>
                  <ul className="min-w-0 flex-1 space-y-3 text-step--1">
                    {byCategory.map(([c, v, items], i) => (
                      <li key={c}>
                        <div className="flex items-center gap-2 font-medium">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
                          <span className="flex-1 truncate">{c}</span>
                          <span className="tabular-nums">{won(v)}</span>
                          <span className="w-10 text-right tabular-nums text-ink-2">{pct(v)}</span>
                        </div>
                        <ul className="mt-1 space-y-0.5 pl-[18px] text-ink-2">
                          {items.map(it => (
                            <li key={it.id} className="flex items-center gap-2">
                              <span className="flex-1 truncate">{it.name}</span>
                              <span className="tabular-nums">{won(it.mine)}</span>
                              <span className="w-10 text-right tabular-nums text-ink-3">{pct(it.mine)}</span>
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </aside>
        </section>

        <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 pt-4 text-step--1 text-ink-3">
          <span>
            {persisted ? "브라우저 영구 보관 켜짐" : "브라우저 자동 보관 중"}
            {cacheAt && ` · 마지막 저장 ${new Date(cacheAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}`}
          </span>
          <span>이 브라우저에 기한 없이 자동 보관돼요. 다른 PC로 옮기거나 브라우저 기록을 비울 때는 「파일로 저장」을 이용해 주세요.</span>
        </footer>
      </main>

      {editing !== null && (
        <SubForm initial={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSave={save} onDelete={editing === "new" ? undefined : remove} />
      )}
      {toast && <div role="status" className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-ink px-4 py-2 text-step--1 text-white shadow-2">{toast}</div>}
    </div>
  );
}
