import { ArrowDownUp, Columns3, Search, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { STATUS_LABELS } from "@/components/common/statusLabels";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { PROJECT_STATUSES } from "@/core/activity/status";
import {
  OTHER_STACK,
  type filterOptions,
  PROJECT_SORT_KEYS,
  type ProjectColumnId,
  type ProjectView,
} from "@/core/projects/view";
import { providerFor } from "@/core/providers/registry";
import { FilterMenu } from "./FilterMenu";
import { COLUMN_LABELS } from "./projectColumns";

export interface ProjectsToolbarProps {
  search: string;
  onSearchChange: (search: string) => void;
  view: ProjectView;
  onViewChange: (changes: Partial<ProjectView>) => void;
  options: ReturnType<typeof filterOptions>;
  showDirtyFilter: boolean;
  /** Columns that exist in this scope ("Workspace" only exists in "All projects"). */
  columns: readonly ProjectColumnId[];
  isFiltered: boolean;
  onReset: () => void;
}

function stackLabel(id: string): string {
  return id === OTHER_STACK ? "Other" : (providerFor(id)?.displayName ?? id);
}

/** "/" focuses the search unless the user is typing or a dialog or menu is open. */
function useSearchShortcut() {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target : null;
      const isBusy =
        target?.closest("input, textarea, select, [contenteditable='true']") != null ||
        document.querySelector("[role=dialog], [role=alertdialog], [role=menu]") !== null;
      if (isBusy) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);
  return input;
}

export function ProjectsToolbar(props: ProjectsToolbarProps) {
  const { search, onSearchChange, view, onViewChange, options, columns } = props;
  const searchInput = useSearchShortcut();
  const sortKeys = PROJECT_SORT_KEYS.filter((key) => columns.includes(key));

  return (
    <div
      role="toolbar"
      aria-label="Project filters"
      className="flex flex-wrap items-center gap-1.5 border-b px-4 py-2"
    >
      <div className="relative w-64">
        <Search
          className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          ref={searchInput}
          type="text"
          role="searchbox"
          aria-label="Search projects"
          placeholder="Search projects ( / )"
          className="pl-7"
          value={search}
          onChange={(event) => {
            onSearchChange(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            if (search === "") event.currentTarget.blur();
            else onSearchChange("");
          }}
        />
      </div>

      <FilterMenu
        label="Stack"
        options={options.stacks.map((option) => ({ ...option, label: stackLabel(option.value) }))}
        selected={view.stacks}
        onChange={(stacks) => {
          onViewChange({ stacks });
        }}
      />
      <FilterMenu
        label="Framework"
        options={options.frameworks.map((option) => ({ ...option, label: option.value }))}
        selected={view.frameworks}
        onChange={(frameworks) => {
          onViewChange({ frameworks });
        }}
      />
      <FilterMenu
        label="Status"
        options={options.statuses.map((option) => ({
          ...option,
          label: STATUS_LABELS[option.value],
        }))}
        selected={view.statuses}
        onChange={(statuses) => {
          onViewChange({ statuses: PROJECT_STATUSES.filter((item) => statuses.includes(item)) });
        }}
      />
      {props.showDirtyFilter ? (
        <Button
          variant={view.dirtyOnly ? "secondary" : "outline"}
          aria-pressed={view.dirtyOnly}
          title="Only projects with uncommitted changes"
          onClick={() => {
            onViewChange({ dirtyOnly: !view.dirtyOnly });
          }}
        >
          Uncommitted
        </Button>
      ) : null}
      <Button
        variant={view.favoritesOnly ? "secondary" : "outline"}
        aria-pressed={view.favoritesOnly}
        title="Only favorites"
        onClick={() => {
          onViewChange({ favoritesOnly: !view.favoritesOnly });
        }}
      >
        Favorites
      </Button>
      {props.isFiltered ? (
        <Button variant="ghost" onClick={props.onReset}>
          <X aria-hidden />
          Reset filters
        </Button>
      ) : null}

      <div className="ml-auto flex gap-1.5">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost">
              <ArrowDownUp aria-hidden />
              Sort
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuRadioGroup
              value={view.sort.key}
              onValueChange={(value) => {
                const key = PROJECT_SORT_KEYS.find((item) => item === value);
                if (key) onViewChange({ sort: { key, desc: key === "activity" } });
              }}
            >
              {sortKeys.map((key) => (
                <DropdownMenuRadioItem key={key} value={key}>
                  {COLUMN_LABELS[key]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={view.sort.desc}
              onCheckedChange={(desc) => {
                onViewChange({ sort: { ...view.sort, desc } });
              }}
            >
              {view.sort.key === "activity" ? "Newest first" : "Descending"}
            </DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost">
              <Columns3 aria-hidden />
              Columns
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {columns
              .filter((id) => id !== "name") // always shown
              .map((id) => (
                <DropdownMenuCheckboxItem
                  key={id}
                  checked={!view.hiddenColumns.includes(id)}
                  onSelect={(event) => {
                    event.preventDefault(); // stay open to change several
                  }}
                  onCheckedChange={(checked) => {
                    onViewChange({
                      hiddenColumns: checked
                        ? view.hiddenColumns.filter((hidden) => hidden !== id)
                        : [...view.hiddenColumns, id],
                    });
                  }}
                >
                  {COLUMN_LABELS[id]}
                </DropdownMenuCheckboxItem>
              ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
