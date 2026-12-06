/**
 * Unwrap values returned through the OpenCLI browser bridge.
 *
 * The bridge may wrap evaluate results as {value}, {result}, {data} or pass
 * them through directly depending on host version; tolerate all four instead
 * of guessing one shape.
 */
export function unwrapEvaluateResult(value) {
    if (value == null) return value;
    if (typeof value !== 'object') return value;
    if ('value' in value && Object.keys(value).length === 1) return value.value;
    if ('result' in value && Object.keys(value).length === 1) return value.result;
    return value;
}
