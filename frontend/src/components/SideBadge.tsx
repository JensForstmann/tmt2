import { Component } from 'solid-js';
import { TTeamSides, TTeamString } from '../../../common';

const sideClass = (side: TTeamSides | TTeamString) => {
	switch (side) {
		case 'CT':
			return 'bg-ct';
		case 'T':
		case 'TERRORIST':
			return 'bg-t';
		case 'Spectator':
			return 'bg-spec';
		default:
			return 'bg-base-300 text-base-content';
	}
};

/** Shows a side (or the team string of a chat message) in the colors of the in-game scoreboard. */
export const SideBadge: Component<{ side: TTeamSides | TTeamString; class?: string }> = (props) => (
	<span
		class={`badge border-0 font-semibold text-black ${sideClass(props.side)} ${props.class ?? ''}`}
	>
		{props.side}
	</span>
);
