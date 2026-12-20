/**
 * Based on https://stackoverflow.com/a/65996386
 *
 * @param textToCopy
 * @param node Set this to a HTML Element. Needed if copy button is in a modal.
 */
export const copyToClipboard = async (textToCopy: string, node?: HTMLElement) => {
	// Navigator clipboard api needs a secure context (https), it is undefined otherwise
	const clipboard = navigator.clipboard as Clipboard | undefined;
	if (clipboard && window.isSecureContext) {
		await clipboard.writeText(textToCopy);
	} else {
		// Use the 'out of viewport hidden text area' trick
		const textArea = document.createElement('textarea');
		textArea.value = textToCopy;

		// Move textarea out of the viewport so it's not visible
		textArea.style.position = 'absolute';
		textArea.style.left = '-999999px';

		(node ?? document.body).prepend(textArea);
		textArea.select();

		try {
			// eslint-disable-next-line @typescript-eslint/no-deprecated -- no alternative without a secure context (plain http)
			document.execCommand('copy');
		} catch (error) {
			console.error(error);
		} finally {
			textArea.remove();
		}
	}
};
