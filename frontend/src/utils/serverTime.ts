/** Difference between the clock of the server and the clock of the browser. Unit: ms */
let offset = -Infinity;

/**
 * Must be called directly after receiving a message from the server.
 *
 * Every message arrives with a delay, which makes the calculated offset too small. Therefore the
 * highest offset (= message with the shortest delay) is the most accurate one.
 *
 * @param timestamp point of time when the server sent the message (ISO)
 */
export const syncServerTime = (timestamp: string) => {
	const serverTime = Date.parse(timestamp);
	if (!isNaN(serverTime)) {
		offset = Math.max(offset, serverTime - Date.now());
	}
};

/**
 * Current time of the server (unix time in milliseconds). Independent of the browser's clock.
 */
export const getServerTime = () => Date.now() + offset;
