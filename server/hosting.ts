import type { RequestHandler } from 'express';

// Reuse the class site's live session check; never copy its secrets or database.
export function classHubAccess(
  authUrl: string,
  publicOrigin: string,
  allowedMemberIds: readonly string[] = [],
): RequestHandler {
  const target = new URL(authUrl);
  const allowedMembers = new Set(allowedMemberIds);
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password)
    throw new Error('FRAGMENT_AUTH_URL 必须是无凭据的 HTTP(S) 地址');
  return async (req, res, next) => {
    if (req.path === '/api/health' && ['GET', 'HEAD'].includes(req.method)) return next();
    res.setHeader('Cache-Control', 'private, no-store');
    let status = 401;
    if (req.headers.cookie) {
      try {
        const response = await fetch(target, {
          headers: { cookie: req.headers.cookie },
          signal: AbortSignal.timeout(5000),
          redirect: 'error',
        });
        if (response.ok) {
          const member = (await response.json()) as { id?: string; role?: string };
          if (member.role === 'owner' ||
              (typeof member.id === 'string' && allowedMembers.has(member.id))) return next();
          status = 403;
        } else status = [401, 403].includes(response.status) ? response.status : 503;
      } catch {
        status = 503;
      }
    }
    if (status === 401 && req.method === 'GET' && !req.path.startsWith('/api/'))
      return res.redirect(303, `${publicOrigin}/`);
    return res.status(status).json({
      error:
        status === 503
          ? '主站登录验证暂时不可用，请稍后重试'
          : status === 403
            ? '此账号尚未获得碎片匣使用权限，请联系站长'
            : '请先在班级共享站登录已授权账号，再打开碎片匣',
    });
  };
}
