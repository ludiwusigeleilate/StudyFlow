import { readFile } from 'node:fs/promises';

try {
  const configPath = new URL('../cloud/studyflow-cloud.json', import.meta.url);
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  const candidate = process.argv[2];
  if (!candidate && config.provider !== 'postgres') {
    throw Error('正式客户端需要配置 PostgreSQL 账号服务。');
  }
  const url = new URL(candidate ?? config.url);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw Error('请使用不带凭据、路径和参数的 HTTPS 账号服务地址。');
  }
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    throw Error('请启用 TLS 证书验证后重新检查。');
  }
  const response = await fetch(new URL('/healthz', url), {
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  if (response.status !== 200 || (await response.json()).ok !== true) {
    throw Error('账号服务未返回正常的数据库健康状态。');
  }
  console.log(`${candidate ? '候选' : '客户端内置'}账号服务通过 HTTPS 健康检查。`);
} catch (error) {
  const cause = error.cause?.code;
  console.error(`账号服务发布检查失败。${error.message}${cause ? ` (${cause})` : ''}`);
  process.exitCode = 1;
}
