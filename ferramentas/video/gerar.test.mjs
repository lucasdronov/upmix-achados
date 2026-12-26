// Roda a ferramenta de verdade contra uma API falsa local: não gasta créditos.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";

const SCRIPT = join(import.meta.dirname, "gerar.mjs");
const ID = "17f20503-6c24-4c16-946b-35dbbce2af2f";

async function cenario(t, { tarefa = { status: "SUCCEEDED" }, statusCriacao = 200 } = {}) {
  const pedidos = [];
  const server = createServer(async (req, res) => {
    const partes = [];
    for await (const parte of req) partes.push(parte);
    const corpo = Buffer.concat(partes);
    pedidos.push({ rota: `${req.method} ${req.url}`, corpo });
    const base = `http://127.0.0.1:${server.address().port}`;
    const json = (dados, status = 200) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(dados));
    if (req.url === "/v1/uploads") return json({ uploadUrl: `${base}/bucket`, fields: { key: "k" }, runwayUri: "runway://foto" });
    if (req.url === "/bucket") return res.writeHead(204).end();
    if (req.url === "/v1/image_to_video") return json(statusCriacao === 200 ? { id: ID } : { error: "falhou" }, statusCriacao);
    if (req.url === `/v1/tasks/${ID}`) {
      return json({ id: ID, createdAt: "2026-12-26T00:00:00Z", output: [`${base}/video.mp4`], ...tarefa });
    }
    if (req.url === "/video.mp4") return res.end("conteudo-do-video");
    json({ error: "rota desconhecida" }, 404);
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(() => server.close());

  const pasta = await mkdtemp(join(tmpdir(), "upmix-"));
  await writeFile(join(pasta, "mop.jpg"), "foto");
  const rodar = (args, env = { RUNWAYML_API_SECRET: "key_teste" }) =>
    new Promise((ok) =>
      execFile(
        process.execPath,
        [SCRIPT, ...args],
        { cwd: pasta, env: { PATH: process.env.PATH, RUNWAYML_BASE_URL: `http://127.0.0.1:${server.address().port}`, ...env } },
        (erro, stdout, stderr) => ok({ codigo: erro?.code ?? 0, stdout, stderr }),
      ),
    );
  const criacoes = () => pedidos.filter((p) => p.rota === "POST /v1/image_to_video");
  return { pasta, pedidos, rodar, criacoes };
}

// Cada teste tem servidor e pasta próprios, então podem rodar juntos.
describe("gerar", { concurrency: true }, () => {
  test("gera e salva o vídeo com um único pedido cobrado", async (t) => {
    const c = await cenario(t);
    const r = await c.rodar(["mop.jpg", "--movimento", "mop spins", "--segundos", "4"]);
    assert.equal(r.codigo, 0, r.stderr);
    assert.equal(c.criacoes().length, 1);
    assert.deepEqual(JSON.parse(c.criacoes()[0].corpo), {
      model: "gen4_turbo", promptImage: "runway://foto", promptText: "mop spins", ratio: "720:1280", duration: 4,
    });
    assert.match(r.stdout, /20 créditos/);
    assert.match(r.stdout, new RegExp(ID));
    assert.equal(await readFile(join(c.pasta, "videos", "mop-17f20503.mp4"), "utf8"), "conteudo-do-video");
  });

  test("não reenvia quando a criação falha", async (t) => {
    const c = await cenario(t, { statusCriacao: 500 });
    const r = await c.rodar(["mop.jpg"]);
    assert.equal(r.codigo, 1);
    assert.equal(c.criacoes().length, 1);
  });

  test("mostra o motivo quando a tarefa falha", async (t) => {
    const c = await cenario(t, { tarefa: { status: "FAILED", failure: "imagem recusada", failureCode: "SAFETY.INPUT.IMAGE" } });
    const r = await c.rodar(["mop.jpg"]);
    assert.equal(r.codigo, 1);
    assert.match(r.stderr, /imagem recusada \(SAFETY\.INPUT\.IMAGE\)/);
  });

  test("--retomar baixa sem criar outra tarefa", async (t) => {
    const c = await cenario(t);
    const r = await c.rodar(["--retomar", ID]);
    assert.equal(r.codigo, 0, r.stderr);
    assert.equal(c.criacoes().length, 0);
    assert.deepEqual(await readdir(join(c.pasta, "videos")), ["video-17f20503.mp4"]);
  });

  test("--simular e pedidos inválidos não chamam a API", async (t) => {
    const c = await cenario(t);
    assert.equal((await c.rodar(["mop.jpg", "--simular"], {})).codigo, 0);
    for (const args of [[], ["nao-existe.jpg"], ["mop.gif"], ["mop.jpg", "--segundos", "11"], ["mop.jpg", "--movimento", " "], ["mop.jpg", "--xyz"]]) {
      assert.equal((await c.rodar(args)).codigo, 1, args.join(" "));
    }
    assert.match((await c.rodar(["mop.jpg"], {})).stderr, /Falta RUNWAYML_API_SECRET/);
    assert.equal(c.pedidos.length, 0);
  });
});
