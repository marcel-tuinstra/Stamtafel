// Zegt tegen de hub wie er verbindt, voor de MCP-server in .mcp.json.
import { koppen } from './identiteit.mjs';

process.stdout.write(JSON.stringify(koppen));
