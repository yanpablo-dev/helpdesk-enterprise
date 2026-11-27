// Autenticação sem dependências externas: senha com scrypt e token assinado com HMAC-SHA256.
import crypto from 'node:crypto';

const SECRET = process.env.HELPDESK_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_HOURS = Number(process.env.HELPDESK_TOKEN_HOURS || 12);

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 32);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored).split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

const b64 = (s) => Buffer.from(s).toString('base64url');

export function signToken(user) {
  const payload = { sub: user.id, role: user.role, exp: Date.now() + TOKEN_HOURS * 3600_000 };
  const body = b64(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyToken(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    return payload.exp > Date.now() ? payload : null;
  } catch {
    return null;
  }
}

/** Middleware: carrega req.user a partir do cabeçalho Authorization. */
export function authenticate(db) {
  return async (req, res, next) => {
    const header = req.headers.authorization || '';
    const payload = verifyToken(header.startsWith('Bearer ') ? header.slice(7) : null);
    if (!payload) return res.status(401).json({ error: 'Sessão expirada ou inválida. Entre novamente.' });
    const { rows } = await db.query(
      'SELECT id, name, email, role, department, active FROM users WHERE id = $1',
      [payload.sub],
    );
    const user = rows[0];
    if (!user || !user.active) return res.status(401).json({ error: 'Usuário inativo.' });
    req.user = user;
    next();
  };
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Seu perfil não tem permissão para esta ação.' });
    }
    next();
  };
}

export const isStaff = (user) => user.role === 'tecnico' || user.role === 'admin';
