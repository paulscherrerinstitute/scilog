import {ExpressRequestHandler, Request, Response} from '@loopback/rest';

/** Authenticate OAuth logout navigation without overriding explicit credentials. */
export const cookieToToken: ExpressRequestHandler = (
  request: Request,
  response: Response,
  next: () => void,
): void => {
  if (isLogoutRequest(request)) {
    // Clear the handoff even if authentication subsequently rejects the request.
    response.clearCookie('id_token', {path: '/'});
    if (!request.headers.authorization) {
      const cookie = request.headers.cookie
        ?.split(';')
        .map(value => value.trim())
        .find(value => value.startsWith('id_token='));
      const token = cookie?.slice('id_token='.length);
      if (token) request.headers.authorization = `Bearer ${token}`;
    }
  }
  next();
};

/** Match GET OAuth logout requests, allowing an API prefix and trailing slash. */
function isLogoutRequest(request: Request): boolean {
  return (
    request.method === 'GET' && /\/auth\/[^/]+\/logout\/?$/.test(request.path)
  );
}
