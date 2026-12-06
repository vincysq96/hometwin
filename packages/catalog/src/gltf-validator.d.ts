/** Minimal types for the Khronos glTF-Validator (the package ships none). */
declare module 'gltf-validator' {
  interface Report {
    issues: {
      numErrors: number;
      numWarnings: number;
      messages: { severity: number; message: string; code: string }[];
    };
  }
  const validator: {
    validateBytes(data: Uint8Array, options?: { maxIssues?: number }): Promise<Report>;
  };
  export default validator;
}
