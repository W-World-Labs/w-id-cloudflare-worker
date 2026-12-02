import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Env } from '../../types';
import { createDb } from '../../db/client';
import { getTenant } from '../../middleware/domain';
import {
  EMAIL_TEMPLATE_KEYS,
  EmailTemplateService,
  type EmailTemplateDefinition,
  type EmailTemplateKey,
} from '../../services/email-template';
import { z } from 'zod';

const emailTemplatesRouter = new Hono<{ Bindings: Env }>();

const templatePatchSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  subjectTemplate: z.string().min(1).optional(),
  htmlTemplate: z.string().min(1).optional(),
  textTemplate: z.string().min(1).optional(),
  variables: z.array(z.string()).optional(),
  enabled: z.boolean().optional(),
});

const templateUpdateSchema = z.object({
  name: z.string().min(1),
  description: z.string().nullable(),
  subjectTemplate: z.string().min(1),
  htmlTemplate: z.string().min(1),
  textTemplate: z.string().min(1),
  variables: z.array(z.string()),
  enabled: z.boolean(),
});

function isValidTemplateKey(key: string): key is EmailTemplateKey {
  return EMAIL_TEMPLATE_KEYS.includes(key as EmailTemplateKey);
}

function isSameTemplate(left: EmailTemplateDefinition, right: EmailTemplateDefinition): boolean {
  return left.name === right.name
    && left.description === right.description
    && left.subjectTemplate === right.subjectTemplate
    && left.htmlTemplate === right.htmlTemplate
    && left.textTemplate === right.textTemplate
    && left.enabled === right.enabled
    && JSON.stringify(left.variables) === JSON.stringify(right.variables);
}

async function parseJsonBody<T>(c: Context<{ Bindings: Env }>, schema: z.ZodType<T>) {
  try {
    const body = await c.req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'invalid_schema' }, 400);
    }
    return parsed.data;
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
}

emailTemplatesRouter.use('*', async (c, next) => {
  const currentUser = c.get('currentUser' as never) as { role?: string } | undefined;
  if (currentUser?.role !== 'super_admin') {
    return c.json({ error: 'forbidden' }, 403);
  }

  await next();
});

emailTemplatesRouter.get('/templates', async (c) => {
  const tenant = getTenant(c);
  const service = new EmailTemplateService(createDb(c.env.DB));
  const defaults = service.listDefaultTemplates();

  const templates = await Promise.all(defaults.map(async (defaultTemplate) => {
    const template = await service.resolveTemplate(tenant.id, defaultTemplate.key);
    if (!template) return null;

    return {
      template,
      defaultTemplate,
      isCustomized: !isSameTemplate(template, defaultTemplate),
    };
  }));

  return c.json({
    templates: templates.filter((template): template is NonNullable<typeof template> => template !== null),
  });
});

emailTemplatesRouter.get('/templates/:key', async (c) => {
  const key = c.req.param('key');
  if (!isValidTemplateKey(key)) {
    return c.json({ error: 'not_found' }, 404);
  }

  const tenant = getTenant(c);
  const service = new EmailTemplateService(createDb(c.env.DB));
  const template = await service.resolveTemplate(tenant.id, key);
  if (!template) {
    return c.json({ error: 'not_found' }, 404);
  }

  const defaultTemplate = service.getDefaultTemplate(key);

  return c.json({
    template,
    defaultTemplate,
    isCustomized: defaultTemplate ? !isSameTemplate(template, defaultTemplate) : false,
  });
});

emailTemplatesRouter.post('/templates/:key/preview', async (c) => {
  const key = c.req.param('key');
  if (!isValidTemplateKey(key)) {
    return c.json({ error: 'not_found' }, 404);
  }

  const body = await parseJsonBody(c, z.object({
    variables: z.record(z.unknown()),
    template: templatePatchSchema.optional(),
  }));
  if (body instanceof Response) {
    return body;
  }

  const tenant = getTenant(c);
  const service = new EmailTemplateService(createDb(c.env.DB));
  const resolvedTemplate = await service.resolveTemplate(tenant.id, key);
  if (!resolvedTemplate) {
    return c.json({ error: 'not_found' }, 404);
  }

  const previewTemplate = body.template
    ? {
        ...resolvedTemplate,
        ...body.template,
        variables: body.template.variables ?? resolvedTemplate.variables,
      }
    : resolvedTemplate;

  const preview = service.previewTemplate(previewTemplate, body.variables);

  return c.json({
    preview: {
      subject: preview.subject,
      html: preview.html,
      text: preview.text,
    },
  });
});

emailTemplatesRouter.put('/templates/:key', async (c) => {
  const key = c.req.param('key');
  if (!isValidTemplateKey(key)) {
    return c.json({ error: 'not_found' }, 404);
  }

  const body = await parseJsonBody(c, templateUpdateSchema);
  if (body instanceof Response) {
    return body;
  }

  const tenant = getTenant(c);
  const service = new EmailTemplateService(createDb(c.env.DB));

  await service.saveTemplateOverride(tenant.id, {
    key,
    ...body,
  });

  const template = await service.resolveTemplate(tenant.id, key);

  return c.json({
    template,
  });
});

emailTemplatesRouter.post('/templates/:key/reset', async (c) => {
  const key = c.req.param('key');
  if (!isValidTemplateKey(key)) {
    return c.json({ error: 'not_found' }, 404);
  }

  const tenant = getTenant(c);
  const service = new EmailTemplateService(createDb(c.env.DB));

  await service.resetTemplateOverride(tenant.id, key);
  const template = await service.resolveTemplate(tenant.id, key);

  return c.json({
    success: true,
    template,
  });
});

export { emailTemplatesRouter };
