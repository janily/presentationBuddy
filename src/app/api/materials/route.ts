import { NextResponse } from 'next/server';
import { MAX_MATERIAL_BYTES } from '@/src/types/materials';
import { createMaterial, materialDto } from '@/src/services/materials/store';
import { MATERIAL_COOKIE, materialError, requireSameOrigin, uploadSession } from '@/src/services/materials/http';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    // Limit the actual stream too: Content-Length is optional and untrusted.
    const max = MAX_MATERIAL_BYTES + 64 * 1024;
    if (Number(request.headers.get('content-length')) > max) return materialError(new Error('文件超过 10 MiB'), 413);
    if (!request.body) throw new Error('没有收到文件');
    const contentType = request.headers.get('content-type') || '';
    if (!/^multipart\/form-data\s*;/i.test(contentType)) throw new Error('请使用文件上传表单');
    let size = 0;
    // Apply the cap while formData consumes the stream, without retaining a
    // second copy of the entire multipart body in a chunk array and Buffer.
    const bounded = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > max) throw new Error('文件超过 10 MiB');
        controller.enqueue(chunk);
      },
    }));
    let form: FormData;
    try {
      form = await new Response(bounded, { headers: { 'Content-Type': contentType } }).formData();
    } catch {
      if (size > max) return materialError(new Error('文件超过 10 MiB'), 413);
      throw new Error('上传表单不完整，请重新上传');
    }
    const file = form.get('file');
    if (!(file instanceof File)) throw new Error('请选择文件');
    const session = uploadSession(request);
    const record = await createMaterial(session.owner, String(form.get('groupId') || ''), file.name, Buffer.from(await file.arrayBuffer()));
    const response = NextResponse.json(materialDto(record));
    response.cookies.set(MATERIAL_COOKIE, session.token, { httpOnly: true, sameSite: 'strict', secure: new URL(request.url).protocol === 'https:', path: '/', maxAge: 86400 });
    return response;
  } catch (error) { return materialError(error); }
}
