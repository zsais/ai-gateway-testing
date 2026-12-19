import { NextResponse } from 'next/server';
import { getRun } from 'workflow/api';
import type { WorkflowStreamEvent } from '@/lib/schemas';
import { verifyRequestDemoSession } from '@/lib/security';

const WORKFLOW_RUN_ID_PATTERN = /^[a-zA-Z0-9_-]{8,128}$/;

/**
 * Streams durable real-time progress events from a Vercel Workflow run via
 * `getRun(workflowRunId).getReadable()` over Server-Sent Events (SSE).
 *
 * ARCH DECISION: Uses Vercel Workflows' built-in durable Streams primitive
 * (`getWritable()` in steps + `getRun().getReadable()` here) so live step
 * telemetry, retries, HITL suspension hooks, and audit receipts stream across
 * serverless instances without polling `/api/contracts` or needing an extra DB.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ workflowRunId: string }> }
) {
  const session = await verifyRequestDemoSession(request);
  if (!session.authorized) {
    return NextResponse.json(
      { error: session.reason },
      { status: session.status, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { workflowRunId } = await context.params;
  if (!WORKFLOW_RUN_ID_PATTERN.test(workflowRunId)) {
    return NextResponse.json(
      { error: 'Invalid workflowRunId format' },
      { status: 400 }
    );
  }

  const url = new URL(request.url);
  const startIndexParam = url.searchParams.get('startIndex');
  const parsedStartIndex =
    startIndexParam !== null ? Number.parseInt(startIndexParam, 10) : 0;
  const startIndex =
    Number.isFinite(parsedStartIndex) && parsedStartIndex >= 0
      ? parsedStartIndex
      : 0;

  const run = getRun(workflowRunId);
  const readable = run.getReadable<WorkflowStreamEvent>({ startIndex });
  const encoder = new TextEncoder();

  const sseStream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = readable.getReader();
      let index = startIndex;

      const onAbort = () => {
        reader.cancel().catch(() => {});
      };
      request.signal.addEventListener('abort', onAbort, { once: true });

      try {
        while (!request.signal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value !== undefined) {
            const payload = `id: ${index}\ndata: ${JSON.stringify(value)}\n\n`;
            controller.enqueue(encoder.encode(payload));
            index += 1;
          }
        }
        if (!request.signal.aborted) {
          controller.enqueue(encoder.encode(`event: done\ndata: {}\n\n`));
        }
      } catch (err) {
        if (!request.signal.aborted) {
          const message =
            err instanceof Error ? err.message : 'Workflow stream interrupted';
          controller.enqueue(
            encoder.encode(
              `event: stream_error\ndata: ${JSON.stringify({ error: message })}\n\n`
            )
          );
        }
      } finally {
        request.signal.removeEventListener('abort', onAbort);
        reader.releaseLock();
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      }
    },
  });

  return new Response(sseStream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
