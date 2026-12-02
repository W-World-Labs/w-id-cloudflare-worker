/**
 * Pricing Page — 2-tier pricing cards (Free / Enterprise)
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { renderPricingPage } from './pricing-ui';

const pricing = new Hono<{ Bindings: Env }>();

pricing.get('/', (c) => {
    c.header('Cache-Control', 'public, max-age=3600, s-maxage=3600');
    return c.html(renderPricingPage());
});

export { pricing };
