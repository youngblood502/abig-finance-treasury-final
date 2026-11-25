import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { rows, setupDb } from "./helpers";

// prisma/schema.prisma describes the database the SQL migrations build. It is read here with Prisma's own parser (the WebAssembly build that ships in the
// prisma package: no engine, no connection) and compared, both ways, with the catalog of a freshly migrated disposable database.
// What Prisma cannot express (CHECKs, partial and expression indexes, generated columns, RLS, triggers, functions) is in the migrations only.
const SCHEMA = readFileSync(join(__dirname, "../prisma/schema.prisma"), "utf8");

/** Calls one function of Prisma's schema WebAssembly module with one JSON argument. */
function prismaSchema(fn: "validate" | "get_dmmf", params: object): string {
  const decode = new TextDecoder(); let ex: any;
  const str = (p: number, n: number) => decode.decode(new Uint8Array(ex.memory.buffer).slice(p >>> 0, (p >>> 0) + n));
  const placeholder = {
    __wbg_set_message_f22ac4a6869ee695: () => {}, __wbg_Error_e83987f665cf5504: (p: number, n: number) => Error(str(p, n)), __wbg___wbindgen_throw_b855445ff6a94295: (p: number, n: number) => { throw new Error(str(p, n)); },
    __wbindgen_init_externref_table: () => { const t = ex.__wbindgen_externrefs, o = t.grow(4); t.set(0, undefined); t.set(o, undefined); t.set(o + 1, null); t.set(o + 2, true); t.set(o + 3, false); },
  };
  const module = new WebAssembly.Module(readFileSync(join(__dirname, "../node_modules/prisma/build/prisma_schema_build_bg.wasm")));
  ex = new WebAssembly.Instance(module, { __wbindgen_placeholder__: placeholder }).exports; ex.__wbindgen_start();
  const bytes = new TextEncoder().encode(JSON.stringify(params)), ptr = ex.__wbindgen_malloc(bytes.length, 1);
  new Uint8Array(ex.memory.buffer).set(bytes, ptr);
  const r = ex[fn](ptr, bytes.length) as number[];
  if (fn === "validate") { if (r && r[1]) throw ex.__wbindgen_externrefs.get(r[0]); return ""; }
  if (r[3]) throw ex.__wbindgen_externrefs.get(r[2]);
  return str(r[0], r[1]);
}
interface Field { name: string; dbName?: string; kind: "scalar" | "object" | "enum" | "unsupported"; type: string; isList: boolean; isRequired: boolean; isId: boolean; isUnique: boolean; hasDefaultValue: boolean; nativeType?: [string, string[]]; relationFromFields?: string[]; relationToFields?: string[]; relationOnDelete?: string; relationOnUpdate?: string }
interface Model { name: string; dbName: string | null; fields: Field[]; primaryKey: { fields: string[] } | null; uniqueFields: string[][] }

let owner: Client; let models: Model[]; let enums: { name: string; dbName: string | null; values: { name: string }[] }[];
beforeAll(async () => {
  owner = (await setupDb("abig_test_prisma_schema")).owner;
  const d = JSON.parse(prismaSchema("get_dmmf", { prismaSchema: SCHEMA, noColor: true })); models = d.datamodel.models; enums = d.datamodel.enums;
});
afterAll(async () => { await owner?.end(); });

const table = (m: Model) => m.dbName ?? m.name, col = (f: Field) => f.dbName ?? f.name;
const ofModel = (name: string) => models.find((m) => m.name === name)!;
const block = (m: Model) => new RegExp(`^model ${m.name} \\{\\n([\\s\\S]*?)^\\}`, "m").exec(SCHEMA.replace(/\r\n/g, "\n"))![1];
const colOf = (m: Model, field: string) => { const f = m.fields.find((x) => x.name === field); if (f) return col(f); return (new RegExp(`^\\s+${field}\\s.*@map\\("([^"]+)"\\)`, "m").exec(block(m)) ?? [])[1] ?? field; };
/** Fields Prisma has no type for: Unsupported("..."). They are not in the parsed model, so they are read from the text. */
const unsupported = (m: Model) => [...block(m).matchAll(/^\s+(\w+)\s+Unsupported\("([^"]+)"\)(\??)(.*)$/gm)].map((x) => ({ col: (/@map\("([^"]+)"\)/.exec(x[4]) ?? [])[1] ?? x[1], type: x[2], notNull: x[3] !== "?", def: x[4].includes("@default") }));
function pgType(f: Field): string {
  const [n, a] = f.nativeType ?? ["", []];
  const base = f.kind === "enum" ? enums.find((e) => e.name === f.type)!.dbName ?? f.type
    : n === "Uuid" ? "uuid" : n === "Date" ? "date" : n === "Timestamptz" ? "timestamp with time zone" : n === "Decimal" ? (a.length ? `numeric(${a.join(",")})` : "numeric") : n === "VarChar" ? `character varying(${a[0]})` : n === "Char" ? `character(${a[0]})`
    : n === "SmallInt" ? "smallint" : n === "Inet" ? "inet" : n === "Json" ? "json" : n === "Real" ? "real"
    : ({ String: "text", Boolean: "boolean", Int: "integer", BigInt: "bigint", DateTime: "timestamp", Decimal: "numeric(65,30)", Json: "jsonb", Bytes: "bytea", Float: "double precision" } as Record<string, string>)[f.type];
  return base + (f.isList ? "[]" : "");
}
const sorted = (x: string[]) => [...x].sort();

describe("prisma/schema.prisma", () => {
  it("is valid for Prisma", () => { expect(prismaSchema("validate", { prismaSchema: SCHEMA, noColor: true })).toBe(""); });
  it("has exactly the tables the migrations make", async () => {
    expect(sorted(models.map(table))).toEqual(sorted((await rows(owner, "SELECT tablename t FROM pg_tables WHERE schemaname = 'public'")).map((r) => r.t)));
  });
  it("has exactly their columns, with the same type, nullability and presence of a default", async () => {
    const db = (await rows(owner, `SELECT c.relname t, a.attname c, format_type(a.atttypid, a.atttypmod) ty, a.attnotnull nn, (a.atthasdef OR a.attidentity <> '') d
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped`))
      .map((r) => `${r.t}.${r.c} ${r.ty}${r.nn ? " not null" : ""}${r.d ? " default" : ""}`);
    const schema = models.flatMap((m) => [
      ...m.fields.filter((f) => f.kind === "scalar" || f.kind === "enum").map((f) => `${table(m)}.${col(f)} ${pgType(f)}${f.isRequired ? " not null" : ""}${f.hasDefaultValue ? " default" : ""}`),
      ...unsupported(m).map((f) => `${table(m)}.${f.col} ${f.type}${f.notNull ? " not null" : ""}${f.def ? " default" : ""}`)]);
    expect(sorted(schema)).toEqual(sorted(db));
  });
  it("has the same primary keys", async () => {
    const db = (await rows(owner, "SELECT conrelid::regclass::text t, (SELECT string_agg(a.attname, ',' ORDER BY k.n) FROM unnest(conkey) WITH ORDINALITY k(c, n) JOIN pg_attribute a ON a.attrelid = conrelid AND a.attnum = k.c) cols FROM pg_constraint WHERE contype = 'p' AND connamespace = 'public'::regnamespace")).map((r) => `${r.t}(${r.cols})`);
    const schema = models.map((m) => `${table(m)}(${(m.primaryKey?.fields ?? m.fields.filter((f) => f.isId).map((f) => f.name)).map((f) => colOf(m, f)).join(",")})`);
    expect(sorted(schema)).toEqual(sorted(db));
  });
  it("has the same unique rules, apart from the partial and expression indexes Prisma cannot express", async () => {
    const db = (await rows(owner, "SELECT i.indrelid::regclass::text t, (SELECT string_agg(pg_get_indexdef(i.indexrelid, n, false), ',' ORDER BY n) FROM generate_series(1, i.indnkeyatts) n) cols FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid WHERE c.relnamespace = 'public'::regnamespace AND i.indisunique AND NOT i.indisprimary AND i.indpred IS NULL AND i.indexprs IS NULL")).map((r) => `${r.t}(${r.cols})`);
    const schema = models.flatMap((m) => [...m.fields.filter((f) => f.isUnique).map((f) => `${table(m)}(${col(f)})`), ...m.uniqueFields.map((u) => `${table(m)}(${u.map((f) => colOf(m, f)).join(",")})`)]);
    expect(sorted(schema)).toEqual(sorted(db));
  });
  it("has the same plain indexes, by name", async () => {
    const db = (await rows(owner, "SELECT ic.relname n FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid JOIN pg_class ic ON ic.oid = i.indexrelid JOIN pg_am am ON am.oid = ic.relam WHERE c.relnamespace = 'public'::regnamespace AND NOT i.indisunique AND i.indpred IS NULL AND i.indexprs IS NULL AND am.amname = 'btree'")).map((r) => r.n);
    const schema = models.flatMap((m) => [...block(m).matchAll(/@@index\(\[([^\]]+)\](?:, map: "([^"]+)")?\)/g)].map((x) => x[2] ?? `${table(m)}_${x[1].split(",").map((f) => colOf(m, f.trim().replace(/\(.*/, ""))).join("_")}_idx`));
    expect(sorted(schema)).toEqual(sorted(db));
  });
  it("has the same foreign keys, with what happens on delete and update", async () => {
    const ACT: Record<string, string> = { a: "NoAction", r: "Restrict", c: "Cascade", n: "SetNull", d: "SetDefault" };
    const names = (rel: string, key: string) => `(SELECT string_agg(a.attname, ',' ORDER BY k.n) FROM unnest(${key}) WITH ORDINALITY k(c, n) JOIN pg_attribute a ON a.attrelid = ${rel} AND a.attnum = k.c)`;
    const db = (await rows(owner, `SELECT conrelid::regclass::text t, ${names("conrelid", "conkey")} c, confrelid::regclass::text ft, ${names("confrelid", "confkey")} fc, confdeltype d, confupdtype u FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace`))
      .map((r) => `${r.t}(${r.c}) -> ${r.ft}(${r.fc}) delete ${ACT[r.d]} update ${ACT[r.u]}`);
    const schema = models.flatMap((m) => m.fields.filter((f) => f.kind === "object" && f.relationFromFields?.length).map((f) => {
      const to = ofModel(f.type);
      return `${table(m)}(${f.relationFromFields!.map((x) => colOf(m, x)).join(",")}) -> ${table(to)}(${f.relationToFields!.map((x) => colOf(to, x)).join(",")}) delete ${f.relationOnDelete ?? (f.isRequired ? "Restrict" : "SetNull")} update ${f.relationOnUpdate ?? "Cascade"}`;
    }));
    expect(sorted(schema)).toEqual(sorted(db));
  });
  it("has the same enums, values in order", async () => {
    const db = (await rows(owner, "SELECT t.typname n, string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder) v FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid WHERE t.typnamespace = 'public'::regnamespace GROUP BY 1")).map((r) => `${r.n}: ${r.v}`);
    expect(sorted(enums.map((e) => `${e.dbName ?? e.name}: ${e.values.map((v) => v.name).join(",")}`))).toEqual(sorted(db));
  });
  it("names the CHECKs, triggers and special indexes of each table that only the migrations hold", async () => {
    for (const r of await rows(owner, "SELECT conrelid::regclass::text t, conname n FROM pg_constraint WHERE contype = 'c' AND connamespace = 'public'::regnamespace UNION ALL SELECT tgrelid::regclass::text, tgname FROM pg_trigger WHERE NOT tgisinternal"))
      expect({ ...r, named: new RegExp(`\\b${r.n}\\b`).test(block(models.find((m) => table(m) === r.t)!)) }).toEqual({ ...r, named: true });
  });
});
