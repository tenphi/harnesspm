import { createValidationConfig } from '@tenphi/cookbook/eslint-plugin';
import docs from './docs.config.ts';

export default createValidationConfig(docs.theme);
