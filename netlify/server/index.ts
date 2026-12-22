import type { Config } from '@netlify/server';
import { existsSync } from 'fs';
import path from 'path';
import { createApp } from '../../backend/dist/app.js';

function resolveExistingDir(candidates: string[]): string | undefined {
  for (const dir of candidates) {
    if (existsSync(dir)) return dir;
  }
  return undefined;
}

const serverDir = typeof __dirname !== 'undefined' ? __dirname : process.cwd();

const debianEnginePath = path.resolve(
  serverDir,
  '../../node_modules/.prisma/client/libquery_engine-debian-openssl-3.0.x.so.node'
);
if (
  process.platform === 'linux' &&
  !process.env.PRISMA_QUERY_ENGINE_LIBRARY &&
  existsSync(debianEnginePath)
) {
  process.env.PRISMA_QUERY_ENGINE_LIBRARY = debianEnginePath;
}

if (!process.env.CLASS5_MEDIA_DIR) {
  const mediaDir = resolveExistingDir([
    path.resolve(serverDir, '../../media _content_5'),
    path.resolve(process.cwd(), 'media _content_5'),
  ]);
  if (mediaDir) {
    process.env.CLASS5_MEDIA_DIR = mediaDir;
  }
}

const spaDistDir = resolveExistingDir([
  path.resolve(serverDir, '../../frontend/dist'),
  path.resolve(process.cwd(), 'frontend/dist'),
]);

const app = createApp({ spaDistDir });
const port = Number(process.env.PORT) || 5000;

app.listen(port);

export const config: Config = {
  size: 'small',
  includedFiles: [
    '../../frontend/dist/index.html',
    '../../node_modules/.prisma/client/*.so.node',
    '../../node_modules/.prisma/client/*.js',
    '../../node_modules/.prisma/client/*.json',
    '../../node_modules/.prisma/client/schema.prisma',
    '../../media _content_5/**',
  ],
};
