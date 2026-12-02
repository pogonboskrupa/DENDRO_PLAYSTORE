/**
 * Single source of truth for app identity.
 * APP_ID becomes the Play applicationId and is IMMUTABLE after the first upload.
 * android/app/build.gradle + strings.xml must match (checked by scripts/check-policy.mjs).
 */
export const APP_ID = 'com.bihsumar.app';
export const APP_NAME = 'BiH Šumar';
