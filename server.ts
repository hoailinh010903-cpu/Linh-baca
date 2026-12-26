import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function normalizeOutcomeToken(value: unknown): 'B' | 'P' | 'T' | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toUpperCase();
  if (v === 'B' || v === 'BANKER' || v === 'CAI' || v === 'CÁI') return 'B';
  if (v === 'P' || v === 'PLAYER' || v === 'CON') return 'P';
  if (v === 'T' || v === 'TIE' || v === 'HOA' || v === 'HÒA') return 'T';
  return null;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      visionConfigured: Boolean(getGeminiClient()),
    });
  });

  app.post('/api/analyze-frame', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Chưa cấu hình khóa API nhận diện hình ảnh (GEMINI_API_KEY). Bạn hãy thiết lập khóa trong Settings > Secrets của AI Studio để bật nhận diện tự động từ màn hình/camera.',
      });
      return;
    }

    const { imageBase64, mimeType, mode, existingTail } = req.body ?? {};
    if (typeof imageBase64 !== 'string' || imageBase64.length < 100) {
      res.status(400).json({ error: 'Khung hình gửi lên không hợp lệ hoặc rỗng.' });
      return;
    }

    const safeMime =
      mimeType === 'image/png' || mimeType === 'image/webp' ? mimeType : 'image/jpeg';
    const scanMode = mode === 'latest' ? 'latest' : mode === 'roadmap' ? 'roadmap' : 'both';
    const tailStr = Array.isArray(existingTail)
      ? existingTail
          .map((x) => normalizeOutcomeToken(x))
          .filter(Boolean)
          .slice(-16)
          .join(',')
      : '';

    const prompt = [
      'Bạn là hệ thống thị giác máy tính đọc kết quả bàn Baccarat từ ảnh chụp màn hình hoặc camera.',
      `Chế độ quét: ${scanMode}.`,
      tailStr ? `Chuỗi kết quả gần nhất đã ghi nhận (để đối chiếu thứ tự): [${tailStr}].` : '',
      'Hãy kiểm tra ảnh thật cẩn thận và trả về đúng JSON theo schema:',
      '- detected: true nếu thấy rõ bàn Baccarat, bảng cầu (Bead Plate/Big Road) hoặc banner kết quả ván bài; false nếu không thấy hoặc ảnh quá mờ.',
      '- boardType: "bead_plate" (Bảng hạt tròn đặc có chữ B/P/T hoặc C/P/H), "big_road" (Cầu chính vòng tròn rỗng đỏ/xanh), "result_banner" (thông báo thắng ván hiện tại như Banker Win / Player Win / Tie), "mixed", hoặc "none".',
      '- latestOutcome: kết quả MỚI NHẤT đọc được ("B" = Banker/Nhà Cái màu ĐỎ, "P" = Player/Nhà Con màu XANH DƯƠNG, "T" = Tie/Hòa màu XANH LÁ, hoặc "UNKNOWN").',
      '- sequence: mảng chuỗi thứ tự các kết quả đọc được từ trái sang phải, từ trên xuống dưới theo từng cột (Bead Plate ưu tiên). Chỉ dùng "B", "P", "T". Nếu chỉ là banner kết quả 1 ván thì trả mảng 1 phần tử. Nếu không đọc rõ thì trả mảng rỗng [].',
      '- bankerScore & playerScore: điểm số hai cửa nếu nhìn thấy rõ (0-9), nếu không thì null.',
      '- confidence: mức độ rõ nét và chắc chắn khi đọc (0 đến 100).',
      '- notes: ghi chú ngắn gọn bằng tiếng Việt mô tả vị trí đã đọc hoặc lý do nếu ảnh mờ/không có bảng cầu.',
      'QUAN TRỌNG: Không bịa kết quả nếu không nhìn rõ màu đỏ/xanh dương/xanh lá hoặc chữ B/P/T.',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'Read Baccarat roadmaps and game result overlays accurately from images. Never hallucinate outcomes when the image is unclear.',
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              detected: { type: 'boolean' },
              boardType: {
                type: 'string',
                enum: ['bead_plate', 'big_road', 'result_banner', 'mixed', 'none'],
              },
              latestOutcome: {
                type: 'string',
                enum: ['B', 'P', 'T', 'UNKNOWN'],
              },
              sequence: {
                type: 'array',
                items: { type: 'string', enum: ['B', 'P', 'T'] },
              },
              bankerScore: { type: 'integer', nullable: true },
              playerScore: { type: 'integer', nullable: true },
              confidence: { type: 'integer' },
              notes: { type: 'string' },
            },
            required: [
              'detected',
              'boardType',
              'latestOutcome',
              'sequence',
              'confidence',
              'notes',
            ],
          },
        },
        input: [
          {
            type: 'image',
            mime_type: safeMime,
            data: imageBase64,
          },
          {
            type: 'text',
            text: prompt,
          },
        ],
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({
          error: 'Dịch vụ nhận diện không trả về nội dung. Vui lòng thử chụp lại khung hình rõ nét hơn.',
        });
        return;
      }

      const parsed = JSON.parse(rawText);
      const sequence = Array.isArray(parsed.sequence)
        ? parsed.sequence
            .map((t: unknown) => normalizeOutcomeToken(t))
            .filter((x: 'B' | 'P' | 'T' | null): x is 'B' | 'P' | 'T' => x !== null)
        : [];
      const latestOutcome = normalizeOutcomeToken(parsed.latestOutcome) ?? 'UNKNOWN';

      res.json({
        detected: Boolean(parsed.detected),
        boardType: parsed.boardType ?? 'none',
        latestOutcome,
        sequence,
        bankerScore:
          typeof parsed.bankerScore === 'number' && parsed.bankerScore >= 0 && parsed.bankerScore <= 9
            ? parsed.bankerScore
            : null,
        playerScore:
          typeof parsed.playerScore === 'number' && parsed.playerScore >= 0 && parsed.playerScore <= 9
            ? parsed.playerScore
            : null,
        confidence:
          typeof parsed.confidence === 'number'
            ? Math.max(0, Math.min(100, Math.round(parsed.confidence)))
            : 0,
        notes: typeof parsed.notes === 'string' ? parsed.notes : '',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Lỗi không xác định khi gọi API nhận diện.';
      console.error('[/api/analyze-frame] error:', message);
      const status =
        message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
          ? 429
          : message.includes('403') || message.includes('PERMISSION_DENIED') || message.includes('API_KEY')
          ? 403
          : 500;
      const friendlyMsg =
        status === 429
          ? 'Đã đạt giới hạn lượt gọi AI nhận diện (429). Vui lòng tạm dừng quét tự động hoặc nâng cấp khóa API.'
          : status === 403
          ? 'Khóa GEMINI_API_KEY không hợp lệ hoặc không có quyền truy cập (403). Kiểm tra lại trong Settings > Secrets.'
          : `Lỗi nhận diện màn hình: ${message}`;
      res.status(status).json({ error: friendlyMsg });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BaccaLens server listening on http://localhost:${PORT}`);
  });
}

startServer();
