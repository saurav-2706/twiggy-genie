import { NextResponse } from 'next/server';

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: 'twiggy-commerce-api',
    timestamp: new Date().toISOString(),
  });
}
