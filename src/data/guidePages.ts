import type { PageItem, SketchData } from '../types/model';

export const GUIDE_ID = 'pg-57e1b7d9';

export const guidePages: Record<string, PageItem> = {
  "pg-57e1b7d9": {
    "id": "pg-57e1b7d9",
    "title": "Guide",
    "parentId": null,
    "order": 0,
    "blocks": [
      {
        "id": "blk-ac584407",
        "type": "markdown",
        content: `## Try the example

Double-click **Order Engine** in [[pg-order|Order Platform]]. Which orders need a person to review them? Follow **Payment Saga** to see what happens next.

## Ask your AI agent

Keep this tab open with \`pnpm dev\` running. Open this project in a coding agent that can run terminal commands. Try this in its chat.

“Read AGENTS.md. In Diaflex, show me a new page comparing two orders with risk scores of 69 and 70. Use the Order Engine diagram.”

For a follow-up, highlight text and press **Space**. **Send** saves your question locally. If no chat is listening, ask your agent to “answer my sent Diaflex notes”. Press **N** for the queue and answer history.

## Build a lesson

[[pg-132c8345|Markdown & Lesson Layout]] · Put a picture inside a sentence, compare two columns and link to a deeper example.

## Choose a canvas

- [[pg-grammar|Visual Grammar]] · Compare message order with swimlanes, then drill into a node.
- [[pg-sketches|Sketches & Whiteboards]] · Draw a worked example and annotate it.
- [[pg-ce474050|3D Scenes]] · Rotate a spiral to see what a top view hides.

## Use them together

**Can two turns look like one circle?** Start with the prediction in [[pg-132c8345|Markdown]], compare the four views in [[pg-sketches|Sketches & Whiteboards]], then tilt the spiral in [[pg-ce474050|3D Scenes]].

Use **Add** on a canvas to put alternate views in tabs. Use **Nest** on a selected object in Edit when the reader should follow that specific object into a closer view.`
      }
    ],
    "createdAt": 1764060000000,
    "updatedAt": 1764060000000
  },
  "pg-132c8345": {
    "id": "pg-132c8345",
    "title": "Markdown & Lesson Layout",
    "parentId": "pg-57e1b7d9",
    "order": 3,
    "blocks": [
      {
        "id": "blk-d1c32f85",
        "type": "markdown",
        content: `**Start with one question.** Give the reader a prediction to make, a worked example to test it and a way to explore further. Double-click this paragraph to see the Markdown behind it.

## Can a bead make two turns and still look like one circle?`
      },
      {
        "id": "blk-8434ccfc",
        "type": "columns",
        "columns": [
          [
            {
              "id": "blk-d4312f31",
              "type": "markdown",
              content: `### Make a prediction

Looking down at the path !\`sketch [{"type":"ellipse","x":0,"y":0,"width":84,"height":84,"strokeColor":"#6575d9","strokeWidth":5,"roughness":0},{"type":"ellipse","x":72,"y":30,"width":24,"height":24,"backgroundColor":"#ff793d","strokeColor":"#c2410c","roughness":0}]\`

How high is the bead after two turns if it climbs **1.5 units** each turn?

Open [[pg-ce474050|3D Scenes]] and tilt the view to check. Set **Rise per turn** to \`0\` and try again.`
            }
          ],
          [
            {
              "id": "blk-f8289087",
              "type": "markdown",
              content: `### Check the numbers

| Turns | Rise per turn | Height above start |
| --- | --- | --- |
| 1 | 1.5 | 1.5 |
| 2 | 1.5 | 3 |
| 2 | 0 | 0 |

The top view hides the height. Both paths trace the same circle.`
            }
          ]
        ],
        "ratios": [
          0.5,
          0.5
        ]
      },
      {
        "id": "blk-f6096009",
        "type": "markdown",
        content: `## Build a lesson like this

- **Sections.** Start a line with \`##\` for a heading or \`###\` for a smaller one. Use \`**bold**\` for the key change. Double-click a table cell to edit just that value.
- **Inline pictures.** In the text editor, place the cursor and choose **Sketch**. Click the small picture to enlarge or edit it. For a photo or screenshot, use a full sketch and follow [[pg-sketch-images|Images & Annotations]].
- **Columns.** In **Edit**, use the split icon on a block to put the example beside the explanation. Start at 50/50, then drag the divider. Narrow panes stack the columns.
- **Links and tabs.** Choose **Link a page…** in the text editor to connect a deeper question. For another view of the same example, add a tab to the canvas. A [[pg-grammar|diagram]] can show the steps and a [[pg-sketches|sketch]] can show the path.

### Show the calculation

Wrap code in triple backticks and put the language on the opening line. Here the language is \`python\`.

\`\`\`python
turns = 2
rise_per_turn = 1.5
print(turns * rise_per_turn)  # 3.0
\`\`\``
      }
    ],
    "createdAt": 1764060000000,
    "updatedAt": 1764060000000
  },
  "pg-ce474050": {
    "id": "pg-ce474050",
    "title": "3D Scenes",
    "parentId": "pg-57e1b7d9",
    "order": 2,
    "blocks": [
      {
        "id": "blk-ccc63913",
        "type": "markdown",
        content: `**Can you see both turns?** Drag the empty space until you’re looking straight down. The path looks almost flat, and the higher turn looks larger because it’s closer to you. Tilt back to the side and press **Play** to follow the orange bead.`
      },
      {
        "id": "blk-df42b3bf",
        "type": "scene",
        "title": "One circle or two turns?",
        "scene": {
          "camera": {
            "position": [
              4,
              5.5,
              9
            ],
            "target": [
              0,
              1.9,
              0
            ]
          },
          "grid": false,
          "sliders": [
            {
              "id": "rise",
              "label": "Rise per turn",
              "min": 0,
              "max": 2,
              "step": 0.1,
              "value": 1.5
            }
          ],
          "timeline": {
            "steps": 120,
            "initial": 75,
            "fps": 20
          },
          "objects": [
            {
              "id": "track",
              "type": "path",
              "point": [
                "2*cos(pi*i/30)",
                "rise*i/60",
                "2*sin(pi*i/30)"
              ],
              "count": 121,
              "reveal": false,
              "color": "#6575d9"
            },
            {
              "id": "trail",
              "type": "path",
              "point": [
                "2*cos(pi*i/30)",
                "rise*i/60+0.035",
                "2*sin(pi*i/30)"
              ],
              "count": 121,
              "color": "#019e8b"
            },
            {
              "id": "start",
              "type": "sphere",
              "size": [
                0.24,
                0.24,
                0.24
              ],
              "position": [
                2,
                0,
                0
              ],
              "label": "Start",
              "color": "#019e8b"
            },
            {
              "id": "bead",
              "type": "sphere",
              "size": [
                0.48,
                0.48,
                0.48
              ],
              "at": [
                "2*cos(pi*t/30)",
                "rise*t/60",
                "2*sin(pi*t/30)"
              ],
              "color": "#ff793d"
            }
          ]
        }
      },
      {
        "id": "blk-bec5192e",
        "type": "markdown",
        content: `### Change the path

Set **Rise per turn** to **0** to flatten the spiral. Now set it to **2** and scrub **Step** from **0** to **60**. The bead is directly above Start, two units higher. At **120** it has made two full turns. Each turn takes 60 steps because the scene splits one rotation into 60 equal angles.

### Find your way back

Click inside the scene, scroll to zoom and right-drag to pan. **Reset** restores the camera. In a focused pane, **View → Minimap** gives you a top view. Click the map to recenter.

### Make your own

- Choose **Add → 3D tab**, then **Objects** to insert a shape. In **Edit**, select it and drag a **Move** arrow or a **Rotate** ring. **Details** has precise coordinates.
- Bookmark the shape with **Save to Objects** to reuse it in this browser. **Save view** sets the opening camera and step.
- Select an unlinked object and choose **Nest** to put a diagram, sketch or scene behind it. In **View**, click the object to follow the branch.

**Try asking an agent** to “add a second bead half a turn behind the orange one and keep my camera.” The agent can read your current view, step and slider values.`
      }
    ],
    "createdAt": 1764060000000,
    "updatedAt": 1764060000000
  },
  "pg-aaa7b6d1": {
    "id": "pg-aaa7b6d1",
    "title": "Drawing overlays",
    "parentId": "pg-sketches",
    "order": 3,
    "blocks": [
      {
        "id": "blk-31cafc7d",
        "type": "markdown",
        content: `**Same request, different route.** You look up book 42 twice. The cache starts empty. Hide the drawing with the stacked layers button and predict which two steps disappear on the second lookup. Show the drawing to compare both trips.`
      },
      {
        "id": "blk-a5009add",
        "type": "diagram",
        "title": "Why does the second lookup skip the database?",
        "diagram": {
          "direction": "LR",
          "nodes": [
            {
              "id": "Ask",
              "label": "Get price",
              "shape": "stadium",
              "color": "gray",
              "x": 40,
              "y": 173,
              "width": 132,
              "height": 54
            },
            {
              "id": "Hit",
              "label": "In cache?",
              "shape": "diamond",
              "color": "gray",
              "x": 250,
              "y": 142,
              "width": 160,
              "height": 116
            },
            {
              "id": "Read",
              "label": "Read cached price",
              "shape": "rect",
              "color": "gray",
              "x": 540,
              "y": 48,
              "width": 190,
              "height": 58
            },
            {
              "id": "Reply",
              "label": "Return price",
              "shape": "stadium",
              "color": "gray",
              "x": 945,
              "y": 173,
              "width": 144,
              "height": 54
            },
            {
              "id": "DB",
              "label": "Query database",
              "shape": "cylinder",
              "color": "gray",
              "x": 453,
              "y": 320,
              "width": 166,
              "height": 68
            },
            {
              "id": "Fill",
              "label": "Cache the price",
              "shape": "rect",
              "color": "gray",
              "x": 710,
              "y": 325,
              "width": 162,
              "height": 58
            }
          ],
          "edges": [
            {
              "id": "e_Ask_Hit_1",
              "source": "Ask",
              "target": "Hit",
              "kind": "solid"
            },
            {
              "id": "e_Hit_Read_2",
              "source": "Hit",
              "target": "Read",
              "kind": "solid",
              "label": "Yes"
            },
            {
              "id": "e_Read_Reply_3",
              "source": "Read",
              "target": "Reply",
              "kind": "solid"
            },
            {
              "id": "e_Hit_DB_4",
              "source": "Hit",
              "target": "DB",
              "kind": "solid",
              "label": "No"
            },
            {
              "id": "e_DB_Fill_5",
              "source": "DB",
              "target": "Fill",
              "kind": "solid"
            },
            {
              "id": "e_Fill_Reply_6",
              "source": "Fill",
              "target": "Reply",
              "kind": "solid"
            }
          ],
          "subgraphs": [],
          "overlays": [
            {
              "anchor": "Ask",
              "elements": [
                {
                  "type": "text",
                  "x": 17,
                  "y": -40,
                  "text": "book:42",
                  "strokeColor": "#4338ca",
                  "fontSize": 20
                }
              ]
            },
            {
              "anchor": "Hit",
              "elements": [
                {
                  "type": "text",
                  "x": -41,
                  "y": 137,
                  "text": "1. No entry yet",
                  "strokeColor": "#c2410c",
                  "fontSize": 20
                },
                {
                  "type": "ellipse",
                  "x": 156,
                  "y": 118,
                  "width": 52,
                  "height": 34,
                  "strokeWidth": 2,
                  "strokeColor": "#c2410c"
                },
                {
                  "type": "text",
                  "x": -39,
                  "y": -69,
                  "text": "2. Key found",
                  "strokeColor": "#087f72",
                  "fontSize": 20
                },
                {
                  "type": "ellipse",
                  "x": 199,
                  "y": -21,
                  "width": 52,
                  "height": 34,
                  "strokeWidth": 2,
                  "strokeColor": "#087f72"
                }
              ]
            },
            {
              "anchor": "DB",
              "elements": [
                {
                  "type": "text",
                  "x": 14,
                  "y": 79,
                  "text": "price = $18",
                  "strokeColor": "#c2410c",
                  "fontSize": 20
                }
              ]
            },
            {
              "anchor": "Fill",
              "elements": [
                {
                  "type": "text",
                  "x": -4,
                  "y": 73,
                  "text": "book:42 → $18",
                  "strokeColor": "#c2410c",
                  "fontSize": 20
                },
                {
                  "type": "arrow",
                  "x": 87,
                  "y": -8,
                  "points": [
                    [
                      0,
                      0
                    ],
                    [
                      0,
                      -87
                    ],
                    [
                      -68,
                      -138
                    ],
                    [
                      -110,
                      -203
                    ]
                  ],
                  "strokeColor": "#087f72",
                  "strokeWidth": 2,
                  "strokeStyle": "dashed"
                },
                {
                  "type": "text",
                  "x": -153,
                  "y": -123,
                  "text": "saved by #1,\nread by #2",
                  "strokeColor": "#087f72",
                  "fontSize": 17
                }
              ]
            },
            {
              "anchor": "Read",
              "elements": [
                {
                  "type": "text",
                  "x": 16,
                  "y": -38,
                  "text": "reuse the $18",
                  "strokeColor": "#087f72",
                  "fontSize": 20
                }
              ]
            },
            {
              "anchor": "Reply",
              "elements": [
                {
                  "type": "text",
                  "x": 10,
                  "y": 64,
                  "text": "$18 both times",
                  "strokeColor": "#4338ca",
                  "fontSize": 17
                }
              ]
            }
          ]
        }
      },
      {
        "id": "blk-118405b7",
        "type": "markdown",
        content: `The dashed arrow connects **two separate requests**. The first saves $18 under \`book:42\`. The second finds that entry, skipping the database query and the cache write. [How lazy loading works](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/Strategies.html)

**Try a change.** Press Space, select the diamond, then press Enter. Choose **Draw → On diagram** and ask “The database price changed to $21, but the cached $18 hasn't expired. Show which price the next reader sees and why.”

## Shipping sandbox`
      },
      {
        "id": "blk-78d92e0c",
        "type": "markdown",
        content: `**Does a $50 cart qualify?** Click the stacked layers icon in the diagram toolbar to **Hide drawing**. Follow the rule, then click **Show drawing** to check your answer.`
      },
      {
        "id": "blk-d20fd1d0",
        "type": "diagram",
        "title": "Who gets free shipping?",
        "diagram": {
          "direction": "LR",
          "nodes": [
            {
              "id": "Cart",
              "label": "Cart total",
              "shape": "rect",
              "color": "gray",
              "x": 40,
              "y": 115,
              "width": 130,
              "height": 56
            },
            {
              "id": "Check",
              "label": "At least $50?",
              "shape": "diamond",
              "color": "gray",
              "x": 260,
              "y": 84,
              "width": 182,
              "height": 118
            },
            {
              "id": "Free",
              "label": "Free shipping",
              "shape": "rect",
              "color": "gray",
              "x": 580,
              "y": 35,
              "width": 155,
              "height": 56
            },
            {
              "id": "Paid",
              "label": "Pay shipping",
              "shape": "rect",
              "color": "gray",
              "x": 580,
              "y": 195,
              "width": 155,
              "height": 56
            },
            {
              "id": "n_6e9f1",
              "label": "New Node",
              "shape": "rect",
              "color": "gray",
              "x": 783,
              "y": 107,
              "width": 164,
              "height": 54
            },
            {
              "id": "n_b3815",
              "label": "New Node",
              "shape": "rect",
              "color": "gray",
              "x": 995,
              "y": 107,
              "width": 164,
              "height": 54,
              "subgraphId": "sg_8aca5"
            },
            {
              "id": "n_65876",
              "label": "New Node",
              "shape": "rect",
              "color": "gray",
              "x": 1207,
              "y": 107,
              "width": 164,
              "height": 54,
              "subgraphId": "sg_6715b"
            },
            {
              "id": "n_c8a98",
              "label": "New Node",
              "shape": "rect",
              "color": "gray",
              "x": 1419,
              "y": 107,
              "width": 164,
              "height": 54
            }
          ],
          "edges": [
            {
              "id": "e_Cart_Check_1",
              "source": "Cart",
              "target": "Check",
              "kind": "solid"
            },
            {
              "id": "e_Check_Free_2",
              "source": "Check",
              "target": "Free",
              "kind": "solid",
              "label": "Yes"
            },
            {
              "id": "e_Check_Paid_3",
              "source": "Check",
              "target": "Paid",
              "kind": "solid",
              "label": "No"
            }
          ],
          "subgraphs": [
            {
              "id": "sg_8aca5",
              "title": "Subgraph",
              "color": "gray",
              "x": 971,
              "y": 67,
              "width": 212,
              "height": 140
            },
            {
              "id": "sg_807c7",
              "title": "Group",
              "color": "gray",
              "x": 48,
              "y": 48,
              "width": 280,
              "height": 200
            },
            {
              "id": "sg_6715b",
              "title": "Subgraph",
              "color": "gray",
              "x": 1183,
              "y": 67,
              "width": 212,
              "height": 140
            }
          ],
          "overlays": [
            {
              "anchor": "Check",
              "elements": [
                {
                  "type": "text",
                  "x": -212,
                  "y": -9,
                  "text": "$32 + $18",
                  "fontSize": 20,
                  "strokeColor": "#087f5b"
                },
                {
                  "type": "text",
                  "x": 10,
                  "y": -45,
                  "text": "Equality counts!",
                  "fontSize": 20,
                  "strokeColor": "#087f5b"
                },
                {
                  "type": "ellipse",
                  "x": 301,
                  "y": -61,
                  "width": 193,
                  "height": 81,
                  "strokeWidth": 3,
                  "strokeColor": "#087f5b"
                },
                {
                  "type": "line",
                  "x": 73,
                  "y": 86,
                  "points": [
                    [
                      0,
                      0
                    ],
                    [
                      11,
                      9
                    ],
                    [
                      32,
                      -10
                    ]
                  ],
                  "strokeWidth": 3,
                  "strokeColor": "#087f5b"
                }
              ]
            }
          ]
        }
      },
      {
        "id": "blk-cc6bf635",
        "type": "markdown",
        content: `**Try another case.** Press Space, select the diamond and press Enter. Choose **Draw → On diagram** and send “Replace the $50 example with a $49 cart. Circle the outcome and show how much more I need.”

The drawing follows the diamond if you move it. Hiding it leaves the [Mermaid flowchart](https://mermaid.js.org/syntax/flowchart.html) intact.

[[pg-sketches|Back to Sketches & Whiteboards]]`
      }
    ],
    "createdAt": 1764060000000,
    "updatedAt": 1764060000000
  }
};

export const spiralSketch: SketchData = {
  elements: [
    {"id":"ov_title","angle":0,"roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"a009","seed":325932823,"version":2,"versionNonce":1892582354,"isDeleted":false,"updated":1797421903529,"locked":false,"type":"text","x":90,"y":4,"width":448,"height":25,"strokeColor":"#1e1e1e","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roundness":null,"boundElements":[],"link":null,"text":"Four ways to capture one idea     /     A bead climbs a spiral","originalText":"Four ways to capture one idea     /     A bead climbs a spiral","fontSize":26,"fontFamily":5,"textAlign":"left","verticalAlign":"top","containerId":null,"lineHeight":1.25,"autoResize":true},
    {"id":"ov_3d","type":"rectangle","x":806,"y":66,"width":231,"height":58,"angle":0,"strokeColor":"#6741d9","backgroundColor":"#ede9fe","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"a0V","roundness":null,"seed":778420809,"version":3,"versionNonce":146451111,"isDeleted":false,"boundElements":[{"type":"text","id":"w5578LeZiDBS0exaXrwsx"}],"updated":1797421903532,"link":"diaflex://pg-ce474050","locked":false},
    {"id":"ov_rule","type":"text","x":20,"y":160,"width":157.24169921875,"height":71.25,"angle":0,"strokeColor":"#364152","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"a1","roundness":null,"seed":629482183,"version":2,"versionNonce":1051765703,"isDeleted":false,"boundElements":[],"updated":1797421903531,"link":null,"locked":false,"text":"Each full turn\nraises the bead\nby the same amount.","fontSize":19,"fontFamily":5,"textAlign":"left","verticalAlign":"top","containerId":null,"originalText":"Each full turn\nraises the bead\nby the same amount.","autoResize":true,"lineHeight":1.25},
    {"id":"ov_phase0","type":"rectangle","x":315,"y":145,"width":148,"height":35,"angle":0,"strokeColor":"#1864ab","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":0,"opacity":100,"groupIds":[],"frameId":null,"index":"a2","roundness":null,"seed":988320041,"version":3,"versionNonce":342819815,"isDeleted":false,"boundElements":[{"type":"text","id":"aNpRWmA6nheDjnRmHrVIe"}],"updated":1797421903531,"link":null,"locked":false},
    {"id":"ov_edge0","type":"arrow","x":389,"y":179.5,"width":0,"height":13,"angle":0,"strokeColor":"#1864ab","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"a3","roundness":null,"seed":847458791,"version":2,"versionNonce":257268455,"isDeleted":false,"boundElements":[],"updated":1797421903531,"link":null,"locked":false,"points":[[0,0],[0,13]],"lastCommittedPoint":null,"startBinding":null,"endBinding":null,"startArrowhead":null,"endArrowhead":"arrow","elbowed":false},
    {"id":"ov_phase1","type":"rectangle","x":315,"y":195,"width":148,"height":35,"angle":0,"strokeColor":"#1864ab","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":0,"opacity":100,"groupIds":[],"frameId":null,"index":"a4","roundness":null,"seed":267289609,"version":3,"versionNonce":1659611369,"isDeleted":false,"boundElements":[{"type":"text","id":"9gRJNJaHbNwjC5WRnvt56"}],"updated":1797421903532,"link":null,"locked":false},
    {"id":"ov_edge1","type":"arrow","x":389,"y":229.5,"width":0,"height":13,"angle":0,"strokeColor":"#1864ab","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"a5","roundness":null,"seed":254958855,"version":2,"versionNonce":1473226247,"isDeleted":false,"boundElements":[],"updated":1797421903531,"link":null,"locked":false,"points":[[0,0],[0,13]],"lastCommittedPoint":null,"startBinding":null,"endBinding":null,"startArrowhead":null,"endArrowhead":"arrow","elbowed":false},
    {"id":"ov_phase2","type":"rectangle","x":315,"y":245,"width":148,"height":35,"angle":0,"strokeColor":"#1864ab","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":0,"opacity":100,"groupIds":[],"frameId":null,"index":"a6","roundness":null,"seed":2037586665,"version":3,"versionNonce":1760237895,"isDeleted":false,"boundElements":[{"type":"text","id":"Ss9eCkc7l3Bf6hNx9fixC"}],"updated":1797421903532,"link":null,"locked":false},
    {"id":"ov_ring","type":"ellipse","x":601,"y":153,"width":105,"height":105,"angle":0,"strokeColor":"#087f5b","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"a7","roundness":null,"seed":1594827815,"version":2,"versionNonce":387665191,"isDeleted":false,"boundElements":[],"updated":1797421903531,"link":null,"locked":false},
    {"id":"ov_bead","type":"ellipse","x":696,"y":197,"width":18,"height":18,"angle":0,"strokeColor":"#c2410c","backgroundColor":"#ff922b","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"a8","roundness":null,"seed":939644361,"version":2,"versionNonce":1961409737,"isDeleted":false,"boundElements":[],"updated":1797421903531,"link":null,"locked":false},
    {"id":"ov_top","type":"text","x":583,"y":267,"width":108.40625,"height":20,"angle":0,"strokeColor":"#087f5b","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"a9","roundness":null,"seed":570820423,"version":2,"versionNonce":950341703,"isDeleted":false,"boundElements":[],"updated":1797421903531,"link":null,"locked":false,"text":"Seen from above","fontSize":16,"fontFamily":5,"textAlign":"left","verticalAlign":"top","containerId":null,"originalText":"Seen from above","autoResize":true,"lineHeight":1.25},
    {"id":"ov_helix","type":"line","x":993,"y":256,"width":144,"height":113,"angle":0,"strokeColor":"#6741d9","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":3,"strokeStyle":"solid","roughness":0,"opacity":100,"groupIds":[],"frameId":null,"index":"aA","roundness":null,"seed":1857434793,"version":2,"versionNonce":1546140585,"isDeleted":false,"boundElements":[],"updated":1797421903531,"link":null,"locked":false,"points":[[0,0],[0,1],[-2,2],[-4,3],[-6,4],[-10,5],[-14,6],[-18,6],[-24,7],[-30,7],[-36,7],[-43,7],[-50,7],[-57,7],[-64,6],[-72,6],[-80,5],[-87,4],[-94,2],[-101,1],[-108,-1],[-114,-3],[-120,-5],[-126,-7],[-130,-9],[-134,-12],[-138,-14],[-140,-17],[-142,-19],[-144,-22],[-144,-25],[-144,-27],[-142,-30],[-140,-33],[-138,-35],[-134,-38],[-130,-40],[-126,-42],[-120,-45],[-114,-47],[-108,-48],[-101,-50],[-94,-52],[-87,-53],[-80,-54],[-72,-55],[-64,-56],[-57,-56],[-50,-56],[-43,-57],[-36,-57],[-30,-56],[-24,-56],[-18,-56],[-14,-55],[-10,-54],[-6,-53],[-4,-52],[-2,-51],[0,-50],[0,-49],[0,-48],[-2,-47],[-4,-46],[-6,-45],[-10,-44],[-14,-44],[-18,-43],[-24,-42],[-30,-42],[-36,-42],[-43,-42],[-50,-42],[-57,-42],[-64,-43],[-72,-43],[-80,-44],[-87,-46],[-94,-47],[-101,-48],[-108,-50],[-114,-52],[-120,-54],[-126,-56],[-130,-58],[-134,-61],[-138,-63],[-140,-66],[-142,-68],[-144,-71],[-144,-74],[-144,-77],[-142,-79],[-140,-82],[-138,-84],[-134,-87],[-130,-89],[-126,-92],[-120,-94],[-114,-96],[-108,-98],[-101,-99],[-94,-101],[-87,-102],[-80,-103],[-72,-104],[-64,-105],[-57,-105],[-50,-106],[-43,-106],[-36,-106],[-30,-106],[-24,-105],[-18,-105],[-14,-104],[-10,-103],[-6,-102],[-4,-102],[-2,-101],[0,-99],[0,-98]],"lastCommittedPoint":null,"startBinding":null,"endBinding":null,"startArrowhead":null,"endArrowhead":null},
    {"id":"ov_bead2","type":"ellipse","x":984,"y":198,"width":18,"height":18,"angle":0,"strokeColor":"#c2410c","backgroundColor":"#ff922b","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"aB","roundness":null,"seed":645105255,"version":2,"versionNonce":105475943,"isDeleted":false,"boundElements":[],"updated":1797421903531,"link":null,"locked":false},
    {"id":"ov_cap0","type":"text","x":48,"y":317,"width":100.24169921875,"height":23.75,"angle":0,"strokeColor":"#364152","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"aC","roundness":null,"seed":1362868105,"version":2,"versionNonce":1892998793,"isDeleted":false,"boundElements":[],"updated":1797421903531,"link":null,"locked":false,"text":"State the rule","fontSize":19,"fontFamily":5,"textAlign":"left","verticalAlign":"top","containerId":null,"originalText":"State the rule","autoResize":true,"lineHeight":1.25},
    {"id":"ov_cap1","type":"text","x":314,"y":317,"width":113.28564453125,"height":23.75,"angle":0,"strokeColor":"#1864ab","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"aD","roundness":null,"seed":992223623,"version":2,"versionNonce":1515514503,"isDeleted":false,"boundElements":[],"updated":1797421903531,"link":null,"locked":false,"text":"Trace the steps","fontSize":19,"fontFamily":5,"textAlign":"left","verticalAlign":"top","containerId":null,"originalText":"Trace the steps","autoResize":true,"lineHeight":1.25},
    {"id":"ov_cap2","type":"text","x":580,"y":317,"width":116.06884765625,"height":23.75,"angle":0,"strokeColor":"#087f5b","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"aE","roundness":null,"seed":298704489,"version":2,"versionNonce":1370105193,"isDeleted":false,"boundElements":[],"updated":1797421903531,"link":null,"locked":false,"text":"Draw one view","fontSize":19,"fontFamily":5,"textAlign":"left","verticalAlign":"top","containerId":null,"originalText":"Draw one view","autoResize":true,"lineHeight":1.25},
    {"id":"ov_cap3","type":"text","x":846,"y":317,"width":119.24169921875,"height":23.75,"angle":0,"strokeColor":"#6741d9","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"aF","roundness":null,"seed":559175847,"version":2,"versionNonce":293863847,"isDeleted":false,"boundElements":[],"updated":1797421903531,"link":null,"locked":false,"text":"Rotate and play","fontSize":19,"fontFamily":5,"textAlign":"left","verticalAlign":"top","containerId":null,"originalText":"Rotate and play","autoResize":true,"lineHeight":1.25},
    {"id":"w5578LeZiDBS0exaXrwsx","type":"text","x":886.76123046875,"y":83.75,"width":69.4775390625,"height":22.5,"angle":0,"strokeColor":"#6741d9","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"aG","roundness":null,"seed":972263497,"version":3,"versionNonce":853956711,"isDeleted":false,"boundElements":[],"updated":1797421903532,"link":null,"locked":false,"text":"3D Scene","fontSize":18,"fontFamily":5,"textAlign":"center","verticalAlign":"middle","containerId":"ov_3d","originalText":"3D Scene","autoResize":true,"lineHeight":1.25},
    {"id":"aNpRWmA6nheDjnRmHrVIe","type":"text","x":370.11328125,"y":150,"width":37.7734375,"height":25,"angle":0,"strokeColor":"#1864ab","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"aH","roundness":null,"seed":1871486761,"version":3,"versionNonce":395773321,"isDeleted":false,"boundElements":[],"updated":1797421903532,"link":null,"locked":false,"text":"Start","fontSize":20,"fontFamily":5,"textAlign":"center","verticalAlign":"middle","containerId":"ov_phase0","originalText":"Start","autoResize":true,"lineHeight":1.25},
    {"id":"9gRJNJaHbNwjC5WRnvt56","type":"text","x":352.0517578125,"y":200,"width":73.896484375,"height":25,"angle":0,"strokeColor":"#1864ab","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"aI","roundness":null,"seed":668200711,"version":3,"versionNonce":359445383,"isDeleted":false,"boundElements":[],"updated":1797421903532,"link":null,"locked":false,"text":"First turn","fontSize":20,"fontFamily":5,"textAlign":"center","verticalAlign":"middle","containerId":"ov_phase1","originalText":"First turn","autoResize":true,"lineHeight":1.25},
    {"id":"Ss9eCkc7l3Bf6hNx9fixC","type":"text","x":340.953125,"y":250,"width":96.09375,"height":25,"angle":0,"strokeColor":"#1864ab","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"aJ","roundness":null,"seed":1060676553,"version":3,"versionNonce":1267690601,"isDeleted":false,"boundElements":[],"updated":1797421903532,"link":null,"locked":false,"text":"Second turn","fontSize":20,"fontFamily":5,"textAlign":"center","verticalAlign":"middle","containerId":"ov_phase2","originalText":"Second turn","autoResize":true,"lineHeight":1.25},
    {"id":"ov_md","type":"rectangle","x":8,"y":66,"width":231,"height":58,"angle":0,"strokeColor":"#364152","backgroundColor":"#e9ecef","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"aK","roundness":null,"seed":1972893513,"version":4,"versionNonce":1570339497,"isDeleted":false,"boundElements":[{"type":"text","id":"pza2_S0z4fh0QCJl0T5gt"}],"updated":1797422201501,"link":"diaflex://pg-132c8345","locked":false},
    {"id":"ov_diag","type":"rectangle","x":274,"y":66,"width":231,"height":58,"angle":0,"strokeColor":"#1864ab","backgroundColor":"#a5d8ff","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"aL","roundness":null,"seed":1232911815,"version":3,"versionNonce":153443913,"isDeleted":false,"boundElements":[{"type":"text","id":"SNcCOCCugFkjJWblCotrG"}],"updated":1797421913318,"link":"diaflex://pg-grammar","locked":false},
    {"id":"ov_sketch","type":"rectangle","x":540,"y":66,"width":231,"height":58,"angle":0,"strokeColor":"#087f5b","backgroundColor":"#b2f2bb","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"aM","roundness":null,"seed":671884841,"version":3,"versionNonce":220022471,"isDeleted":false,"boundElements":[{"type":"text","id":"dX6b8PgrsY4IIbEnm3WDy"}],"updated":1797421913318,"link":"diaflex://pg-sketch-canvas","locked":false},
    {"id":"pza2_S0z4fh0QCJl0T5gt","type":"text","x":81.10102844238281,"y":83.75,"width":84.79794311523438,"height":22.5,"angle":0,"strokeColor":"#364152","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"aN","roundness":null,"seed":678785001,"version":4,"versionNonce":1398058281,"isDeleted":false,"boundElements":[],"updated":1797421913318,"link":null,"locked":false,"text":"Markdown","fontSize":18,"fontFamily":5,"textAlign":"center","verticalAlign":"middle","containerId":"ov_md","originalText":"Markdown","autoResize":true,"lineHeight":1.25},
    {"id":"SNcCOCCugFkjJWblCotrG","type":"text","x":317.77904510498047,"y":83.75,"width":143.44190979003906,"height":22.5,"angle":0,"strokeColor":"#1864ab","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"aO","roundness":null,"seed":1576110793,"version":4,"versionNonce":997643751,"isDeleted":false,"boundElements":[],"updated":1797421913318,"link":null,"locked":false,"text":"Mermaid Diagram","fontSize":18,"fontFamily":5,"textAlign":"center","verticalAlign":"middle","containerId":"ov_diag","originalText":"Mermaid Diagram","autoResize":true,"lineHeight":1.25},
    {"id":"dX6b8PgrsY4IIbEnm3WDy","type":"text","x":576.2190475463867,"y":83.75,"width":158.56190490722656,"height":22.5,"angle":0,"strokeColor":"#087f5b","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"index":"aP","roundness":null,"seed":115820969,"version":4,"versionNonce":2088181769,"isDeleted":false,"boundElements":[],"updated":1797421913318,"link":null,"locked":false,"text":"Excalidraw Sketch","fontSize":18,"fontFamily":5,"textAlign":"center","verticalAlign":"middle","containerId":"ov_sketch","originalText":"Excalidraw Sketch","autoResize":true,"lineHeight":1.25}
  ],
  appState: { viewBackgroundColor: '#ffffff' },
};
