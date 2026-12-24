import { Component } from 'solid-js';
import { LogEvent } from '../../../common';
import { t } from '../utils/locale';
import { Card } from './Card';
import { ScrollArea } from './ScrollArea';

export const LogViewer: Component<{
	logs: LogEvent[];
}> = (props) => {
	return (
		<Card title={t('Logs')} class="text-center">
			<ScrollArea items={props.logs} label={t('Logs')}>
				{formatLogEvent}
			</ScrollArea>
		</Card>
	);
};

const formatLogEvent = (e: LogEvent) => {
	const d = new Date(e.timestamp);
	return (
		<>
			<span title={d.toLocaleString()}>{d.toLocaleTimeString()}</span>
			{`: ${e.message}`}
		</>
	);
};
