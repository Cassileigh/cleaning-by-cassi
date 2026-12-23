import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { handleAccountAction } from '../../account/actions';

export const prerender = false;
export const POST: APIRoute = ({ params, request, locals }) =>
  handleAccountAction(params.action, request, env, (work) =>
    locals.cfContext.waitUntil(work),
  );
export const ALL: APIRoute = () =>
  new Response(null, {
    status: 303,
    headers: { Location: '/account', 'Cache-Control': 'no-store' },
  });
