import { Component } from 'solid-js';
import { LogEvent } from '../../../common';
import { t } from '../utils/locale';
import { Card } from './Card';
import { ScrollArea } from './ScrollArea';

export const LogViewer: Component<{
	logs: LogEvent[];
}> = (props) => {
	return (
		<Card title={t('Logs')} flush>
			{/* the lines are part of one grid, so the column of the time has the same width in all of them */}
			<ScrollArea
				items={props.logs}
				label={t('Logs')}
				class="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 px-5 py-4 text-sm [&>div]:contents"
			>
				{formatLogEvent}
			</ScrollArea>
		</Card>
	);
};

const formatLogEvent = (e: LogEvent) => {
	const d = new Date(e.timestamp);
	return (
		<>
			<time
				class="text-base-content/60 text-right text-xs whitespace-nowrap tabular-nums"
				dateTime={e.timestamp}
				title={d.toLocaleString()}
			>
				{d.toLocaleTimeString()}
			</time>
			<span>{e.message}</span>
		</>
	);
};
