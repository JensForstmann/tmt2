import { Component, Show, createEffect, createSignal, onMount, untrack } from 'solid-js';
import { createStore } from 'solid-js/store';
import {
	IConfig,
	IMatch,
	IMatchCreateDto,
	IMatchUpdateDto,
	getErrorMessage,
} from '../../../common';
import { copyObject } from '../utils/copyObject';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { ErrorComponent } from './ErrorComponent';
import { AdvancedSection } from './matchForm/AdvancedSection';
import { GameServerSection } from './matchForm/GameServerSection';
import { MapsSection } from './matchForm/MapsSection';
import { Presets } from './matchForm/Presets';
import { RconSection } from './matchForm/RconSection';
import { TeamsSection } from './matchForm/TeamsSection';
import { MatchFormDto, SectionProps, minifyDto } from './matchForm/utils';

export { getSimpleElectionSteps } from './matchForm/utils';

export const CreateUpdateMatch: Component<
	(
		| {
				mode: 'CREATE';
				match: IMatchCreateDto & { isStopped?: boolean };
		  }
		| {
				mode: 'UPDATE';
				match: IMatch;
		  }
	) & {
		callback: (data: IMatchUpdateDto) => Promise<void>;
		getFinalDto?: (data: MatchFormDto) => string;
	}
> = (props) => {
	const fetcher = createFetcher();
	const [errorMessage, setErrorMessage] = createSignal('');
	// The form works on a copy of the initial match, later changes of props.match are ignored on purpose.
	const [dto, setDto] = createStore<MatchFormDto>(untrack(() => copyObject(props.match)));
	const [json, setJson] = createSignal('');

	createEffect(() => {
		try {
			const tempDto = minifyDto(copyObject(dto));
			setJson(props.getFinalDto?.(tempDto) ?? JSON.stringify(tempDto, undefined, 4));
		} catch (err) {
			setJson('ERROR!\n' + getErrorMessage(err));
		}
	});

	const setTmtLogAddress = () => {
		fetcher<IConfig>('GET', `/api/config`)
			.then((resp) => {
				const tmtLogAddress =
					resp?.tmtLogAddress ?? window.location.protocol + '//' + window.location.host;
				setDto('tmtLogAddress', tmtLogAddress);
			})
			.catch((err: unknown) => console.error(`Cannot get config: ${String(err)}`));
	};

	onMount(() => {
		if (props.mode === 'CREATE') {
			setTmtLogAddress();
		}
	});

	const sectionProps: SectionProps = {
		get mode() {
			return props.mode;
		},
		get initial() {
			return props.match;
		},
		dto: dto,
		setDto: setDto,
		changed: (pre, post, className) =>
			props.mode === 'UPDATE' && pre !== post ? className : '',
	};

	const isStopped = () => props.match.isStopped === true;

	return (
		<div class="space-y-5">
			<Show when={!isStopped() && props.mode === 'CREATE'}>
				<Presets
					matchCreateDto={dto}
					onSelect={(preset) => {
						setDto(copyObject(preset));
						if (!dto.tmtLogAddress) {
							setTmtLogAddress();
						}
					}}
				/>
			</Show>
			<div class="grid gap-5 lg:grid-cols-2 lg:items-start">
				<div class="space-y-5">
					<Show when={!isStopped()}>
						<TeamsSection {...sectionProps} />
					</Show>
					<GameServerSection {...sectionProps} />
				</div>
				<Show when={!isStopped()}>
					<MapsSection {...sectionProps} />
				</Show>
			</div>
			<Show when={!isStopped()}>
				<RconSection {...sectionProps} />
			</Show>
			<AdvancedSection {...sectionProps} json={json()} setJson={setJson} />

			<ErrorComponent errorMessage={errorMessage()} />
			<div class="flex justify-end">
				<button
					class="btn btn-primary"
					onClick={() => {
						setErrorMessage('');
						let dtoFromJson: IMatchUpdateDto;
						try {
							dtoFromJson = JSON.parse(json()) as IMatchUpdateDto;
						} catch {
							setErrorMessage(t('JSON parse error: Invalid JSON'));
							return;
						}
						props
							// again, the JSON payload can be edited by hand
							.callback(minifyDto(dtoFromJson))
							.catch((err: unknown) => setErrorMessage(getErrorMessage(err)));
					}}
				>
					{props.mode === 'CREATE' ? t('Create Match') : t('Update Match')}
				</button>
			</div>
		</div>
	);
};
