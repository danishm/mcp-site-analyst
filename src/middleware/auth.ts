import { Request, Response, NextFunction } from 'express';

/**
 * Bearer token authentication middleware.
 *
 * If MCP_AUTH_TOKEN is set, all requests must include a matching
 * `Authorization: Bearer <token>` header. If unset, auth is disabled
 * (useful for local development).
 */
export function authMiddleware(req: Request, res: Response, next: NextFunction): void {
  const expectedToken = process.env.MCP_AUTH_TOKEN;

  // If no token is configured, auth is disabled
  if (!expectedToken) {
    next();
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: missing Authorization header' },
      id: null,
    });
    return;
  }

  const [scheme, token] = authHeader.split(' ', 2);
  if (scheme !== 'Bearer' || token !== expectedToken) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: invalid token' },
      id: null,
    });
    return;
  }

  next();
}
