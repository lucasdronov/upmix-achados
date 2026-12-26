// Foto do produto -> vídeo vertical (9:16) para o TikTok, via Runway Dev.
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, stat } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parseArgs } from "node:util";
import RunwayML, { TaskFailedError, TaskTimedOutError } from "@runwayml/sdk";

const MODELO = "gen4_turbo";
const CREDITOS_POR_SEGUNDO = 5; // https://docs.dev.runwayml.com/guides/pricing.md (1 crédito = US$ 0,01)
const EXTENSOES = [".jpg", ".jpeg", ".png", ".webp"];
const LIMITE_MB = 200;
const MOVIMENTO_PADRAO =
  "Slow cinematic push-in on the product, soft natural light, the product keeps its exact shape, color and label.";

const USO = `Uso:
  npm run gerar -- foto.jpg [--movimento "descrição"] [--segundos 5] [--simular]
  npm run gerar -- --retomar ID_DA_TAREFA

  --movimento  o que acontece na cena (até 1000 caracteres; inglês costuma funcionar melhor)
  --segundos   de 2 a 10 (padrão 5)
  --simular    valida tudo e mostra o custo, sem chamar a API
  --retomar    baixa o vídeo de uma tarefa já criada, sem pagar de novo`;

class ErroDeUso extends Error {}

async function lerPedido() {
  let args;
  try {
    args = parseArgs({
      allowPositionals: true,
      options: {
        movimento: { type: "string", default: MOVIMENTO_PADRAO },
        segundos: { type: "string", default: "5" },
        simular: { type: "boolean", default: false },
        retomar: { type: "string" },
      },
    });
  } catch (erro) {
    throw new ErroDeUso(erro.message);
  }
  const { values, positionals } = args;
  if (values.retomar) return { retomar: values.retomar, nome: "video" };

  if (positionals.length !== 1) throw new ErroDeUso("Informe uma foto do produto.");
  const [foto] = positionals;
  const extensao = extname(foto).toLowerCase();
  if (!EXTENSOES.includes(extensao)) throw new ErroDeUso(`Use uma foto ${EXTENSOES.join(", ")}.`);
  const info = await stat(foto).catch(() => null);
  if (!info?.isFile()) throw new ErroDeUso(`Foto não encontrada: ${foto}`);
  if (info.size > LIMITE_MB * 1024 * 1024) throw new ErroDeUso(`A foto passa de ${LIMITE_MB} MB.`);

  const segundos = Number(values.segundos);
  if (!Number.isInteger(segundos) || segundos < 2 || segundos > 10) {
    throw new ErroDeUso("--segundos precisa ser um número inteiro de 2 a 10.");
  }
  const movimento = values.movimento.trim();
  if (!movimento || movimento.length > 1000) {
    throw new ErroDeUso("--movimento precisa ter de 1 a 1000 caracteres.");
  }
  return { foto, movimento, segundos, simular: values.simular, nome: basename(foto, extname(foto)) };
}

async function criarVideo(client, { foto, movimento, segundos }) {
  const { uri } = await client.uploads.createEphemeral({ file: createReadStream(foto) });
  // Sem nova tentativa automática: um reenvio poderia cobrar dois vídeos.
  const criacao = client.imageToVideo.create(
    { model: MODELO, promptImage: uri, promptText: movimento, ratio: "720:1280", duration: segundos },
    { maxRetries: 0 },
  );
  criacao.then(
    ({ id }) => console.log(`Tarefa ${id} criada. Gerando…`),
    () => {}, // o erro é tratado por quem espera o resultado
  );
  return criacao.waitForTaskOutput();
}

async function baixar(url, destino) {
  const resposta = await fetch(url);
  if (!resposta.ok) throw new Error(`Falha ao baixar o vídeo (HTTP ${resposta.status}).`);
  await pipeline(Readable.fromWeb(resposta.body), createWriteStream(`${destino}.parcial`));
  await rename(`${destino}.parcial`, destino);
}

async function main() {
  const pedido = await lerPedido();
  if (!pedido.retomar) {
    const creditos = pedido.segundos * CREDITOS_POR_SEGUNDO;
    console.log(`${pedido.segundos}s em 720x1280: ${creditos} créditos (US$ ${(creditos / 100).toFixed(2)}).`);
    if (pedido.simular) return console.log("Simulação: nada foi enviado nem cobrado.");
  }
  if (!process.env.RUNWAYML_API_SECRET) {
    throw new ErroDeUso("Falta RUNWAYML_API_SECRET. Copie .env.example para .env e preencha a chave.");
  }

  const client = new RunwayML();
  const tarefa = pedido.retomar
    ? await client.tasks.retrieve(pedido.retomar).waitForTaskOutput()
    : await criarVideo(client, pedido);

  // Os links da Runway expiram, então o vídeo é salvo no disco.
  await mkdir("videos", { recursive: true });
  const destino = join("videos", `${pedido.nome}-${tarefa.id.slice(0, 8)}.mp4`);
  try {
    await baixar(tarefa.output[0], destino);
  } catch (erro) {
    throw new Error(`${erro.message} O vídeo está pronto; tente: npm run gerar -- --retomar ${tarefa.id}`);
  }
  console.log(`Pronto: ${destino}`);
}

main().catch((erro) => {
  if (erro instanceof ErroDeUso) console.error(`${erro.message}\n\n${USO}`);
  else if (erro instanceof TaskFailedError) {
    const { id, status, failure, failureCode } = erro.taskDetails;
    console.error(`A tarefa ${id} terminou como ${status}: ${failure ?? "sem detalhe"} (${failureCode ?? "sem código"})`);
  } else if (erro instanceof TaskTimedOutError) {
    console.error(`Ainda gerando. Para baixar depois: npm run gerar -- --retomar ${erro.taskDetails.id}`);
  } else console.error(erro.message);
  process.exitCode = 1;
});
