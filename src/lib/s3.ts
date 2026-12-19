import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const bucket = process.env.S3_BUCKET;
// S3_REGION first: Amplify forbids setting AWS_* variables, so AWS_REGION is only whatever the runtime provides
const s3 = new S3Client({ region: process.env.S3_REGION ?? process.env.AWS_REGION ?? "ap-southeast-1" });

export const s3Enabled = () => !!bucket;

export const putUrl = (key: string, type: string) =>
  getSignedUrl(s3, new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: type }), { expiresIn: 300 });

export const getUrl = (key: string) =>
  getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: 3600 });

/** Signed URL for an Item photo, or null when there is none or S3 is off. */
export const photoUrl = async (key: string | null) => (key && s3Enabled() ? getUrl(key) : null);
