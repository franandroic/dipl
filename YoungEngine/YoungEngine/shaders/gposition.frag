#version 450

layout(location = 0) in vec3 viewPos;

layout(location = 0) out vec4 outPosition;

void main() {

    //Writing the view-space position of the nearest surface into rgb
    //Also, coverge into alpha (it gets cleared to 0.0 where there's no object)
    outPosition = vec4(viewPos, 1.0);
}