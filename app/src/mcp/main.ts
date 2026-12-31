// What the Claude desktop app starts, inside the running app's container:
//   docker exec -i holiday-planner-app-1 node src/mcp/main.ts
// Nothing but the protocol may be written to standard output.
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createServer } from './server.ts';

const appUrl = process.env.APP_URL ?? `http://127.0.0.1:${process.env.PORT ?? 8080}`;
serveStdio(() => createServer(appUrl));
