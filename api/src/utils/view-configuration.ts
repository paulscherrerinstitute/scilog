import {HttpErrors} from '@loopback/rest';
import {viewConfigurationSchema} from '../models/view-configuration';

/** A stale tab can still PATCH a view through either repository after upgrade. */
export function validateViewConfiguration(
  data: {configuration?: unknown},
  required = false,
) {
  if (Object.keys(data).some(key => key.startsWith('configuration.'))) {
    throw new HttpErrors.UnprocessableEntity(
      'Refresh SciLog and submit the complete view configuration.',
    );
  }
  if (!required && data.configuration === undefined) return;
  const result = viewConfigurationSchema.safeParse(data.configuration);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new HttpErrors.UnprocessableEntity(
      `Invalid view configuration at ${issue.path.join('.')}. ${issue.message} Refresh SciLog before saving.`,
    );
  }
}
