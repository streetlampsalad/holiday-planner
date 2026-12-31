# Runs every design system check. From the repository root:
#   docker build -t holiday-planner-design design-system && docker run --rm holiday-planner-design
FROM mcr.microsoft.com/playwright:v1.63.0-noble
WORKDIR /design-system/checks
COPY checks/package.json checks/package-lock.json ./
RUN npm ci
COPY . /design-system
CMD ["npm", "test"]
