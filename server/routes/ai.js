/**
 * TRUFOCUS STUDIO ERP — AI ROUTES
 * Module: server/routes/ai.js
 * 
 * Proxies OpenAI completions and models with streaming SSE.
 */

import https from 'https';

const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';

export async function aiRoutes(fastify, options) {
  // 1. GET /api/ai/models
  fastify.get('/models', async (req, reply) => {
    return {
      availableModels: [
        { id: 'gpt-4o', name: 'GPT-4o (Flagship)', description: 'Fast, highly intelligent multimodal model' },
        { id: 'gpt-4o-mini', name: 'GPT-4o Mini (Default)', description: 'Cost-efficient model for quick assistance' },
      ],
      currentModel: OPENAI_MODEL,
      hasApiKey: !!OPENAI_API_KEY,
    };
  });

  // 2. POST /api/ai/chat (Streaming SSE)
  fastify.post('/chat', async (req, reply) => {
    if (!OPENAI_API_KEY) {
      reply.status(500).send({ error: 'OPENAI_API_KEY is not configured on the backend server.' });
      return;
    }

    const body = req.body || {};
    const clientMessages = body.messages || [];
    const crmContext = body.crmContext || '';
    const systemPrompt = body.systemPrompt || 'You are Trufocus AI assistant.';
    const fullSystemPrompt =
      crmContext && !systemPrompt.includes('=== LIVE TRUFOCUS CRM CONTEXT ===')
        ? `${systemPrompt}\n\n=== LIVE CRM CONTEXT ===\n${crmContext}`
        : systemPrompt;

    const formattedMessages = [
      { role: 'system', content: fullSystemPrompt },
      ...clientMessages,
    ];

    const payloadObj = {
      model: OPENAI_MODEL,
      messages: formattedMessages,
      stream: true,
      temperature: 0.7,
    };

    const postData = JSON.stringify(payloadObj);

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': req.headers.origin || 'http://localhost:5173',
      'Access-Control-Allow-Credentials': 'true',
    });

    const apiReq = https.request(
      'https://api.openai.com/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${OPENAI_API_KEY}`,
          'Content-Length': Buffer.byteLength(postData),
        },
      },
      (apiRes) => {
        apiRes.on('data', (chunk) => {
          reply.raw.write(chunk);
        });

        apiRes.on('end', () => {
          reply.raw.end();
        });
      }
    );

    apiReq.on('error', (err) => {
      reply.raw.write(`data: ${JSON.stringify({ error: err.message })}\n\n`);
      reply.raw.end();
    });

    apiReq.write(postData);
    apiReq.end();
  });
}

export default aiRoutes;
