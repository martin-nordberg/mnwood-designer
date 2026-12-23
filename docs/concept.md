
# Emmenwood Designer Concept

## Summary

Emmenwood Designer is a browser-based 3-D CAD program focused on traditional woodworking/cabinet 
making (not CNC machining). It supports designing and visualizing typical furniture designs for
a woodworker who uses standard woodworking techniques.

## Architecture

* Emmenwood Designer is a progressive web application delivered via Cloudflare Workers (much like ProvisionLens).
* The URL will be designer.emmenwood.com.
* The system is predominantly TypeScript with SolidJS for fine-grained reactivity to support pan/zoom/rotate.
* Bun is used for development, deployment builds, etc.
* Tools are configured using Mise to the extent possible.
* Emmenwood Designer files are stored locally on a user's system via the browser's File System Access API.
  They use file extension ".mnwd".
* TBD: use SQLite or something else for file format?

## Early Design Decisions

* Emmenwood Designer is heavily parametric and part-centric.
* The 3-D coordinate system is right-handed Z-up. The origin of the coordinate system can be easily moved
  at any time.
* Drawings are either metric or inches from the start with no effort given to convert from one to the 
  other, at least initially. Default is inches.
* Basic UI is a single page structure with these components:
  * A top level pop-down menu
  * A tool ribbon
  * The main drawing panel
  * A right pane of context-sensitive properties
* Parts are standard 3-D shapes:
  - Rectangular prism (predominant default)
  - Cylinder
  - Etc. as suggested
* A part can be rotated about an axis
* A part can be duplicated:
  - by translation a given x/y/z distance
  - by replication around an axis of symmetry (e.g. four legs of a table)
  - with or without rotation
* Duplicated parts are linked such that stretching any duplicate stretches the others, deleting one 
  deletes them all, etc
* The system supports typical woodworking joinery. At a minimum:
  - Dowels
  - Mortise and tenon (with/without haunch)
  - Loose tenons
  - Through dovetails
  - Through mortise and tenon
  - Blind dovetails
  - Splined miters
  - Dadoes / grooves
  - Rabbets
  - Butt joints
  - Etc. as suggested
* Joints should have common defaults like tenons are 1/3 the thickness of its part.
* Joints themselves have properties (like spacing of dovetails).
* Where joined parts are duplicated such that the duplicates are also adjacent, the joinery is similarly duplicated.
* The system supports edge and face shaping operations:
  - Roundover
  - Chamfer
  - Taper (e.g. part of a table leg)
  - Etc. as suggested
* Key dimensions are placed on drawings automatically with user control over their exact placement
  - Text is sized for readability
  - Text in an inches diagram can be decimal or fractional as a global setting for the model
  - Dimensions can be moved relative to their part and remember their placement
  - Dimensions can be shown/hidden all at once
  - An automatic dimension can be deleted as not useful
* Where linear measurements are entered there are three controls side by side (left to right):
  - A slider with stops every 1/8 inch or 5 cm
  - A text box with the numeric dimension
  - Up/down arrows that increment/decrement by 1/16 inch or 1 mm
* Emmenwood Designer is heavily mouse-driven. The mouse has these main purposes:
  - Left click/drag to select and draw or edit parts (along with the usual focus navigation in non-drawing elements)
  - Zoom in/out using middle click and move/up down
  - Rotate using middle click with Ctrl key and left/right or up/down
  - Right click for a context-sensitive menu
* Keyboard-only accessibility is NOT a priority but can be included where easily feasible.
* Usage will be via a Wacom tablet rather than a mouse; suggest any additional capabilities that brings.
* The right panel of properties varies by context and contains one of:
  - Part dimensions and other properties
  - Joint properties
  - Whole model configuration
  - Etc. as suggested
* The system supports coloring wood part faces as typical North American wood species:
  - Cherry
  - Walnut
  - Maple
  - Poplar
  - Pine
  - Etc. as suggested
* Painting a given color is also supported. (Is it possible to link to Sherwin-Williams colors?)
* Part coloring should have configurable whole-model opacity to visualize joints and hidden details.
* The system treats parts that intersect in space as an error:
  - If two parts do intersect, an error is flagged
  - When manipulating part dimensions via mouse, slider, or up/down arrows, the user is prevented 
    from stretching one part into another part