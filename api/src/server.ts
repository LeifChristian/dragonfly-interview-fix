import { buildApp } from './app.js';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT ?? 5072);

async function main(): Promise<void> {
  const path = process.env.DESK_DB ?? fileURLToPath(new URL('../../data/desk.sqlite', import.meta.url));
  const { server } = await buildApp({ path });
  await server.listen({ port: PORT, host: '127.0.0.1' });
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
