# Vídeos de produto com a Runway

Transforma a foto de um achadinho em um vídeo vertical (720x1280, sem áudio) para o TikTok.

## Preparar (uma vez)

Precisa do Node 22.9 ou mais novo.

```sh
cd ferramentas/video
npm install
cp .env.example .env
```

Abra o `.env` e cole a chave criada em https://dev.runway.com. O `.env` não vai para o Git: nunca coloque a chave no `index.html`.

## Usar

```sh
npm run gerar -- foto.jpg --simular     # confere tudo e mostra o custo, sem cobrar
npm run gerar -- foto.jpg --movimento "The mop spins in the bucket, water splashes"
```

O vídeo sai em `videos/`. Custa 5 créditos por segundo (US$ 0,05): 25 créditos em um vídeo de 5 segundos.

- Prefira foto vertical: a Runway corta a imagem pelo centro para caber em 9:16.
- Se a espera for interrompida, use `npm run gerar -- --retomar ID` para baixar sem pagar de novo.
- Confira se o produto ficou fiel ao real e marque o post como conteúdo gerado por IA no TikTok.

`npm test` testa a ferramenta contra uma API falsa, sem gastar créditos.
