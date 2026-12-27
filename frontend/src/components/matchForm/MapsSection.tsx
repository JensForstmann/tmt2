import autoAnimate from '@formkit/auto-animate';
import { Component, For, Show, createSignal, onMount } from 'solid-js';
import { getErrorMessage } from '../../../../common';
import { SvgAdd, SvgDelete, SvgKeyboardArrowDown, SvgKeyboardArrowUp } from '../../assets/Icons';
import { t } from '../../utils/locale';
import { Card } from '../Card';
import { AddElectionStep, getElectionStepString } from '../ElectionStep';
import { ErrorComponent } from '../ErrorComponent';
import { TextArea } from '../Inputs';
import { Modal } from '../Modal';
import { SectionProps, getSimpleElectionSteps, minifyLines, splitLines } from './utils';

/** Map pool and election steps. */
export const MapsSection: Component<SectionProps> = (props) => {
	let addElectionStepIndex = 0;
	let electionStepModalRef: HTMLDialogElement | undefined;
	let electionStepsRef: HTMLDivElement | undefined;
	const [electionErrorMessage, setElectionErrorMessage] = createSignal('');

	onMount(() => {
		if (electionStepsRef) {
			autoAnimate(electionStepsRef);
		}
	});

	return (
		<Card title={t('Maps')} class="grid gap-4">
			<TextArea
				value={props.dto.mapPool.join('\n')}
				label={t('Map Pool')}
				class={
					'border-2 ' +
					props.changed(
						props.initial.mapPool.join('\n'),
						props.dto.mapPool.join('\n'),
						'input-accent'
					)
				}
				onInput={(e) => props.setDto('mapPool', splitLines(e.currentTarget.value))}
				rows="8"
			/>
			<div class="grid gap-3">
				<span class="text-sm font-medium">{t('Election Steps')}</span>
				<div class="flex flex-wrap items-center gap-2 text-sm">
					<div>{t('Quick Load:')}</div>
					<div class="join">
						<button
							class="btn btn-sm join-item"
							onClick={() => {
								props.setDto('mapPool', minifyLines(props.dto.mapPool));
								try {
									props.setDto(
										'electionSteps',
										getSimpleElectionSteps('BO1', props.dto.mapPool)
									);
									setElectionErrorMessage('');
								} catch (err) {
									setElectionErrorMessage(getErrorMessage(err));
								}
							}}
						>
							{t('Best of 1')}
						</button>
						<button
							class="btn btn-sm join-item"
							onClick={() => {
								props.setDto('mapPool', minifyLines(props.dto.mapPool));
								try {
									props.setDto(
										'electionSteps',
										getSimpleElectionSteps('BO3', props.dto.mapPool)
									);
									setElectionErrorMessage('');
								} catch (err) {
									setElectionErrorMessage(getErrorMessage(err));
								}
							}}
						>
							{t('Best of 3')}
						</button>
						<button
							class="btn btn-sm join-item"
							onClick={() => {
								props.setDto('electionSteps', []);
								setElectionErrorMessage('');
							}}
						>
							{t('Empty')}
						</button>
					</div>
				</div>
				<ErrorComponent errorMessage={electionErrorMessage()} />
				<div
					class={
						'space-y-1 ' +
						props.changed(
							JSON.stringify(props.initial.electionSteps),
							JSON.stringify(props.dto.electionSteps),
							'border-2 border-accent'
						)
					}
					ref={electionStepsRef}
				>
					<For each={props.dto.electionSteps}>
						{(electionStep, index) => (
							<div class="flex items-center">
								<div class="join leading-none">
									<button
										class="btn btn-square btn-xs join-item"
										title={t('Delete step')}
										aria-label={t('Delete step')}
										onClick={() => {
											const newSteps = props.dto.electionSteps.filter(
												(step, stepIndex) => stepIndex !== index()
											);
											props.setDto('electionSteps', newSteps);
										}}
									>
										<SvgDelete />
									</button>
									<button
										class="btn btn-square btn-xs join-item"
										title={t('Move step up')}
										aria-label={t('Move step up')}
										disabled={index() === 0}
										onClick={() => {
											const newSteps = [...props.dto.electionSteps];
											newSteps.splice(index(), 1);
											newSteps.splice(index() - 1, 0, electionStep);
											props.setDto('electionSteps', newSteps);
										}}
									>
										<SvgKeyboardArrowUp />
									</button>
									<button
										class="btn btn-square btn-xs join-item"
										title={t('Move step down')}
										aria-label={t('Move step down')}
										disabled={index() === props.dto.electionSteps.length - 1}
										onClick={() => {
											const newSteps = [...props.dto.electionSteps];
											newSteps.splice(index(), 1);
											newSteps.splice(index() + 1, 0, electionStep);
											props.setDto('electionSteps', newSteps);
										}}
									>
										<SvgKeyboardArrowDown />
									</button>
									<div class="tooltip" data-tip={t('Add new step')}>
										<button
											class="btn btn-square btn-xs join-item"
											aria-label={t('Add new step')}
											onClick={() => {
												addElectionStepIndex = index() + 1;
												electionStepModalRef?.showModal();
											}}
										>
											<SvgAdd />
										</button>
									</div>
								</div>
								<div class="pl-2 font-light">
									{getElectionStepString(electionStep)}
								</div>
							</div>
						)}
					</For>
				</div>
				<Show when={props.dto.electionSteps.length === 0}>
					<button
						class="btn btn-square btn-xs join-item"
						title={t('Add new step')}
						aria-label={t('Add new step')}
						onClick={() => {
							addElectionStepIndex = 1;
							electionStepModalRef?.showModal();
						}}
					>
						<SvgAdd />
					</button>
				</Show>
			</div>
			<Modal ref={electionStepModalRef} class="bg-base-300">
				<AddElectionStep
					index={addElectionStepIndex}
					add={(step) => {
						const newSteps = [...props.dto.electionSteps];
						newSteps.splice(addElectionStepIndex, 0, step);
						props.setDto('electionSteps', newSteps);
						electionStepModalRef?.close();
					}}
				/>
			</Modal>
		</Card>
	);
};
