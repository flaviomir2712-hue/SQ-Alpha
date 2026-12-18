import { Mapview } from "../components/Mapview";

// Home is a thin wrapper that renders the fullscreen map.
//
// Navbar (top) and BottomNavbar (pill) are owned by Layout.jsx and
// rendered around every page, so we MUST NOT re-mount them here —
// doing so used to produce duplicate navbars stacked over each other.
//
// EventModal lifecycle (marker click → view, map click → create) is
// owned internally by <Mapview/>, so we do not render any EventCard
// or EventModal here either; that previously caused the modal to
// open twice on every marker click.
//
// SEMANTICS / SEO: the map on its own isn't scrapable by Google,
// so we add an invisible <h1> (.visually-hidden = Bootstrap) so the
// crawler has a clear page title. Screen readers read it too ("you're
// on the main page — map of events near you"). Sighted users don't
// see it.
export const Home = () => {
	return (
		<div className="home-page">
			<h1 className="visually-hidden">
				SideQuest — Map of events near you
			</h1>
			<Mapview />
		</div>
	);
};
