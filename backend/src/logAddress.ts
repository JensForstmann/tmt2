/**
 * @returns string (valid log address) or null (invalid input)
 */
export const checkAndNormalizeLogAddress = (url: string): string | null => {
	try {
		const urlParts = new URL(url);
		if (urlParts.protocol !== 'http:' && urlParts.protocol !== 'https:') {
			return null;
		}
		// normalize: "http:////127.1.1.1:8080////whatever"" -> "http://127.1.1.1:8080"
		return urlParts.protocol + '//' + urlParts.host;
	} catch {
		return null;
	}
};
