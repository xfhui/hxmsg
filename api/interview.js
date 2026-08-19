const SILICONFLOW_BASE_URL = 'https://api.siliconflow.cn/v1';
const DEFAULT_MODEL = 'Pro/zai-org/GLM-4.7';
const ALLOWED_EMOTIONS = new Set(['normal', 'suspicious', 'happy', 'angry']);

function extractJson(content) {
  const normalized = String(content || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  const start = normalized.indexOf('{');
  const end = normalized.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('Model did not return JSON');
  return JSON.parse(normalized.slice(start, end + 1));
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!process.env.AI_API_KEY) {
    return res.status(503).json({ error: 'AI service is not configured' });
  }

  const { answer, question, job, turn } = req.body || {};
  if (typeof answer !== 'string' || !answer.trim()) {
    return res.status(400).json({ error: 'Answer is required' });
  }

  const systemPrompt = `你是一只一本正经、略带毒舌但不侮辱人的浣熊面试官。
请评价候选人刚刚的回答。评价必须结合具体回答，不超过45个中文字符，幽默、简短、有职业面试感。
只返回一个 JSON 对象，不要使用 Markdown：
{"evaluation":"一句中文评价","emotion":"normal|suspicious|happy|angry"}`;

  try {
    const baseURL = (process.env.AI_BASE_URL || SILICONFLOW_BASE_URL).replace(/\/+$/, '');
    const response = await fetch(`${baseURL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.AI_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: process.env.AI_MODEL || DEFAULT_MODEL,
        temperature: 0.8,
        max_tokens: 120,
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: `岗位：${job?.title || '未知岗位'}\n第${Number(turn || 0) + 1}题：${question || '未提供'}\n候选人回答：${answer.trim().slice(0, 1200)}`
          }
        ]
      })
    });

    if (!response.ok) {
      throw new Error(`SiliconFlow returned HTTP ${response.status}`);
    }

    const completion = await response.json();
    const data = extractJson(completion.choices[0]?.message?.content);
    const evaluation = String(data.evaluation || '').trim().slice(0, 100);
    const emotion = ALLOWED_EMOTIONS.has(data.emotion) ? data.emotion : 'normal';

    if (!evaluation) throw new Error('Model returned an empty evaluation');
    return res.status(200).json({ evaluation, emotion });
  } catch (error) {
    console.error('SiliconFlow request failed:', error?.message || error);
    return res.status(502).json({ error: 'AI request failed' });
  }
}
