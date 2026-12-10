import {createHandler} from './handler.mjs';

// Supabase Edge supplies these runtime globals; no management token is used.
declare const Deno: {
  env: {toObject(): Record<string,string>};
  serve(handler: (request: Request) => Promise<Response>): unknown;
};
Deno.serve(createHandler(Deno.env.toObject()));
